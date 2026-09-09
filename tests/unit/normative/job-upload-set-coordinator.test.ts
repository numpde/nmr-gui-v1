import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../../../src/api/client";
import { requireJobRef } from "../../../src/api/job-ref";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createJobUploadSetController } from "../../../src/features/workspace/job-upload-set-controller";
import { createJobUploadSetCoordinator } from "../../../src/features/workspace/coordinators/job-upload-set-coordinator";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { projectRef } from "../helpers/public-api-refs";
import { jobSnapshot } from "../helpers/job-snapshot";

type Ports = Parameters<typeof createJobUploadSetCoordinator>[0];
const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: credential.principalRef, projectRef: projectRef("project:alpha"), jobRef: requireJobRef("test Job", "job:attachments") };
const refs = ["a", "b"].map((hex) => {
  const ref = `upload:sha256:${hex.repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid test Upload reference.");
  return ref;
});
const upload = { uploadRef: refs[1]!, projectRef: scope.projectRef, creatorRef: scope.principalRef,
  description: "Visible file", byteLength: 3, createdAt: "2026-09-09T00:00:00Z",
  contentHash: `sha256:${"c".repeat(64)}`, finalizedAt: "2026-09-09T00:01:00Z" };

function fixture(state: "open" | "closed" | "cancelled" = "open", overrides: Partial<Ports> = {}) {
  const job = selectJobSnapshot(scope, jobSnapshot({ jobRef: scope.jobRef, projectRef: scope.projectRef, state }))!;
  const controller = createJobUploadSetController();
  const signedRequests = createSignedRequestRuntime();
  const ports: Ports = {
    controller, signedRequests,
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readSelectedJob: () => job, readCredential: () => credential,
    credentialIsUsable: () => true, readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }),
    armTabLocalRecovery: vi.fn(),
    runJobUploadSetRead: vi.fn<Ports["runJobUploadSetRead"]>(async () => ({ status: "success", httpStatus: 200, response: [refs[0]!] })),
    runJobUploadSetReplace: vi.fn<Ports["runJobUploadSetReplace"]>(async () => ({ status: "success", httpStatus: 200, response: refs })),
    ...overrides
  };
  const coordinator = createJobUploadSetCoordinator(ports);
  async function read() {
    coordinator.read(job);
    await vi.waitFor(() => expect(controller.read().view.status).toBe("ready"));
    const view = controller.read().view;
    if (view.status !== "ready") throw new Error("Expected attachment observation.");
    return view;
  }
  return { ports, controller, signedRequests, coordinator, job, read };
}

describe("Job attachment ownership and recovery", () => {
  it("retains the redacted reason for a denied attachment read", async () => {
    const f = fixture("open", { runJobUploadSetRead: vi.fn<Ports["runJobUploadSetRead"]>(async () => ({
      status: "authentication-failure", httpStatus: 401, problemSource: "problem-json",
      problem: { status: 401, title: "Authentication required", detail: `Access denied for ${scope.projectRef}` }
    })) });
    f.coordinator.read(f.job);
    await vi.waitFor(() => expect(f.controller.read().view.status).toBe("error"));
    const view = f.controller.read().view;
    if (view.status !== "error") throw new Error("Expected read failure.");
    expect(view.message).toContain("Authentication required");
    expect(view.message).not.toContain(scope.projectRef);
    expect(view.message).not.toContain("Read them again");
  });

  it("preserves off-page attachments and admits only one update from the observed set", async () => {
    const f = fixture();
    const observed = await f.read();
    f.coordinator.attach(observed, f.job, upload);
    f.coordinator.attach(observed, f.job, upload);
    await vi.waitFor(() => expect(f.controller.read().view.status).toBe("ready"));
    expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1);
    const sent = vi.mocked(f.ports.runJobUploadSetReplace).mock.calls[0]![0];
    expect(JSON.parse(sent.signedRequest.body)).toEqual({ upload_refs: refs });
    expect(f.controller.read().view).toMatchObject({ uploadRefs: refs });
  });

  it("blocks changes after an unknown update until the same Job's complete set is read", async () => {
    const f = fixture("open", { runJobUploadSetReplace: vi.fn<Ports["runJobUploadSetReplace"]>(async () => ({
      status: "unconfirmed", message: "Response lost." })) });
    const observed = await f.read();
    f.coordinator.attach(observed, f.job, upload);
    await vi.waitFor(() => expect(f.controller.read().recovery).not.toBeNull());
    f.coordinator.attach(observed, f.job, upload);
    expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1);
    vi.mocked(f.ports.runJobUploadSetRead).mockResolvedValue({ status: "success", httpStatus: 200, response: refs });
    await f.read();
    expect(f.controller.read()).toMatchObject({ recovery: null, view: { uploadRefs: refs } });
    expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1);
  });

  it("retains the original Job recovery authority across context changes and ignores late success", async () => {
    let settle!: (result: Awaited<ReturnType<Ports["runJobUploadSetReplace"]>>) => void;
    const f = fixture("open", { runJobUploadSetReplace: vi.fn<Ports["runJobUploadSetReplace"]>(() => new Promise((resolve) => { settle = resolve; })) });
    f.coordinator.attach(await f.read(), f.job, upload);
    await vi.waitFor(() => expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1));
    f.signedRequests.cancelAll();
    f.controller.resetForContext();
    const retained = f.controller.read();
    expect(retained).toMatchObject({ view: { status: "idle" }, recovery: { scope } });
    settle({ status: "success", httpStatus: 200, response: refs });
    await Promise.resolve();
    expect(f.controller.read()).toBe(retained);
    const other = { ...scope, jobRef: requireJobRef("other Job", "job:other") };
    const attempt = f.controller.beginRead(other)!;
    f.controller.completeRead(attempt, other, []);
    expect(f.controller.read().recovery).toBe(retained.recovery);
    await f.read();
    expect(f.controller.read().recovery).toBeNull();
  });

  it("does not invent an uncertain update when preparation was interrupted", async () => {
    const f = fixture();
    f.coordinator.attach(await f.read(), f.job, upload);
    expect(f.controller.read().view.status).toBe("preparing");
    f.signedRequests.cancelAll();
    f.controller.resetForContext();
    await Promise.resolve();
    expect(f.controller.read()).toEqual({ view: { status: "idle" }, recovery: null });
    expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
  });

  it.each([
    ["open", true, false], ["closed", true, true], ["cancelled", false, false]
  ] as const)("admits attachment on %s Job with pending=%s: %s", async (state, pending, admitted) => {
    const f = fixture(state);
    const observed = await f.read();
    f.coordinator.attach(observed, f.job, pending ? { ...upload, contentHash: null, finalizedAt: null } : upload);
    if (admitted) await vi.waitFor(() => expect(f.ports.runJobUploadSetReplace).toHaveBeenCalledTimes(1));
    else {
      expect(f.controller.read().view).toBe(observed);
      expect(f.ports.runJobUploadSetReplace).not.toHaveBeenCalled();
    }
  });
});
