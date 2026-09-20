import { expect, it, vi } from "vitest";
import { createApiClient } from "../../../src/api/client";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { createUploadDownloadController } from "../../../src/features/workspace/upload-download-controller";
import { createUploadDownloadCoordinator } from "../../../src/features/workspace/coordinators/upload-download-coordinator";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { projectRef } from "../helpers/public-api-refs";

type Ports = Parameters<typeof createUploadDownloadCoordinator>[0];
const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
const ref = `upload:sha256:${"a".repeat(64)}`;
if (!isUploadRef(ref)) throw new Error("Invalid test reference.");
const upload = { uploadRef: ref, projectRef: scope.projectRef, creatorRef: scope.principalRef, description: "Spectrum",
  byteLength: 3, createdAt: "2026-09-09T00:00:00Z", contentHash: `sha256:${"b".repeat(64)}`, finalizedAt: "2026-09-09T01:00:00Z" };
const target = { scope, uploadRef: upload.uploadRef };
function fixture(overrides: Partial<Ports> = {}) {
  const controller = createUploadDownloadController();
  const ports: Ports = {
    controller, signedRequests: createSignedRequestRuntime(),
    preparer: { ...createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }) },
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }),
    readSelected: () => ({ status: "success", target, upload }),
    blocked: () => false, reportOutcome: vi.fn(),
    openDownload: vi.fn(() => ({ status: "opened" as const, target: { submit: vi.fn(() => "submitted" as const), close: vi.fn() } })),
    runUploadDownloadAccess: vi.fn<Ports["runUploadDownloadAccess"]>(async () => ({ status: "success", httpStatus: 200,
      response: { attachmentUrl: `${scope.apiOrigin}/upload/v1/uploads/${ref}/attachment`, capability: "secret-bearer" } })), ...overrides
  };
  return { ports, controller, coordinator: createUploadDownloadCoordinator(ports) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

it("opens once synchronously and keeps the grant out of state and history", async () => {
  const f = fixture();
  f.coordinator.start(target); f.coordinator.start(target);
  expect(f.ports.openDownload).toHaveBeenCalledTimes(1);
  expect(f.ports.runUploadDownloadAccess).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(f.controller.read().status).toBe("requested"));
  expect(f.ports.reportOutcome).toHaveBeenCalledExactlyOnceWith(`Upload ${ref}: Download requested. Check your browser downloads for progress.`, "success");
  const published = JSON.stringify([f.controller.read(), f.ports.signedRequests.readHistory()]);
  expect(published).not.toContain("secret-bearer");
  expect(published).not.toContain("attachmentUrl");
});

it("reports a blocked tab through the shared outcome port without requesting access", () => {
  const f = fixture({ openDownload: () => ({ status: "blocked" }) });
  f.coordinator.start(target);
  expect(f.controller.read().status).toBe("failed");
  expect(f.ports.runUploadDownloadAccess).not.toHaveBeenCalled();
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(expect.stringContaining("Allow pop-ups for this site"), "error");
});

it.each(["cancel", "context", "scope"] as const)("discards delayed authorization after %s", async interruption => {
  const pending = deferred<Awaited<ReturnType<Ports["runUploadDownloadAccess"]>>>();
  const submit = vi.fn(() => "submitted" as const), close = vi.fn();
  const f = fixture({ openDownload: () => ({ status: "opened", target: { submit, close } }),
    runUploadDownloadAccess: () => pending.promise });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.ports.signedRequests.readHistory().length).toBeGreaterThan(0));
  if (interruption === "cancel") f.coordinator.cancel();
  else if (interruption === "context") { f.ports.signedRequests.cancel("upload-download"); f.controller.interrupt(); }
  else Object.assign(f.ports, { readScope: () => undefined });
  if (interruption !== "scope") expect(close).toHaveBeenCalled();
  pending.resolve({ status: "success", httpStatus: 200, response: {
    attachmentUrl: `${scope.apiOrigin}/upload/v1/uploads/${ref}/attachment`,
    capability: "discarded-secret"
  } });
  await vi.waitFor(() => expect(f.controller.read().status).toBe("cancelled"));
  expect(submit).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalled();
  expect(f.ports.reportOutcome).not.toHaveBeenCalled();
});

it("treats a manually closed tab as cancellation without a false success toast", async () => {
  const close = vi.fn();
  const f = fixture({ openDownload: () => ({ status: "opened", target: { submit: () => "closed", close } }) });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("cancelled"));
  expect(close).toHaveBeenCalled();
  expect(f.ports.reportOutcome).not.toHaveBeenCalled();
});

it("does not close a handed-off tab when the signing context later changes", async () => {
  const close = vi.fn(), submit = vi.fn(() => "submitted" as const);
  const f = fixture({ openDownload: () => ({ status: "opened", target: { submit, close } }) });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("requested"));
  f.coordinator.cancel();
  expect(close).not.toHaveBeenCalled();
  expect(submit).toHaveBeenCalledOnce();
});

it.each(["authorize", "handoff"] as const)("reports %s failure safely and closes its pending tab", async stage => {
  const close = vi.fn();
  const f = fixture({ openDownload: () => ({ status: "opened", target: {
    close, submit: () => { throw new Error("secret-bearer"); }
  } }) });
  if (stage === "authorize") Object.assign(f.ports, { runUploadDownloadAccess: () => { throw new Error("secret-bearer"); } });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("failed"));
  expect(close).toHaveBeenCalledOnce();
  expect(JSON.stringify(f.controller.read())).not.toContain("secret-bearer");
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(expect.stringContaining(stage === "authorize" ? "access could not be confirmed" : "handed to your browser"), "error");
});

it("distinguishes failed signing from an access request that reached the API", async () => {
  const close = vi.fn(), submit = vi.fn(() => "submitted" as const);
  const f = fixture({ openDownload: () => ({ status: "opened", target: { close, submit } }) });
  Object.assign(f.ports.preparer, { post: vi.fn(async () => { throw new Error("private signing detail"); }) });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("failed"));
  expect(f.ports.runUploadDownloadAccess).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledOnce();
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(expect.stringContaining("No request was sent"), "error");
  expect(JSON.stringify(f.controller.read())).not.toContain("private signing detail");
});

it("does not report a stale signing failure after cancellation", async () => {
  const pending = deferred<void>();
  const f = fixture();
  Object.assign(f.ports.preparer, { post: vi.fn(async () => { await pending.promise; throw new Error("private signing detail"); }) });
  f.coordinator.start(target);
  f.coordinator.cancel();
  pending.resolve();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(f.ports.runUploadDownloadAccess).not.toHaveBeenCalled();
  expect(f.ports.reportOutcome).not.toHaveBeenCalled();
});

it("preserves an API rejection's remedy in the toast without adding a retry instruction", async () => {
  const f = fixture({ runUploadDownloadAccess: async () => ({ status: "rejected", httpStatus: 403,
    message: "Download access was rejected. Check that you are using the intended account.",
    evidence: { problemSource: "problem-json", problem: { status: 403, title: "Forbidden" } }
  }) });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("failed"));
  const notify = vi.mocked(f.ports.reportOutcome).mock.calls[0]![0];
  expect(notify).toContain("intended account");
  expect(notify).not.toContain("Try Download file again");
});

it.each([undefined, { problemSource: "fallback" as const, problem: { status: 502, title: "Bad gateway" } }])(
  "keeps fresh-access guidance when no API explanation is available: %j", async evidence => {
  const f = fixture({ runUploadDownloadAccess: async () => ({ status: "unconfirmed", transportCause: "timeout",
    message: "No response confirmed download access.", ...(evidence === undefined ? {} : { evidence }) }) });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("failed"));
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(expect.stringContaining("request fresh access"), "error");
});
