import { UPLOAD_DELETION_OPERATION } from "../../../src/api/upload-deletion";
import { runUploadDeletion as deleteThroughTransport } from "../../../src/api/upload-deletion";
import { publicProblemResponse } from "../helpers/public-problem-response";
import { expect, it, vi } from "vitest";
import { createApiClient } from "../../../src/api/client";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { createUploadDeletionController } from "../../../src/features/workspace/upload-deletion-controller";
import { uploadDeletionHasRecovery } from "../../../src/features/workspace/upload-deletion-state";
import { createUploadDeletionCoordinator } from "../../../src/features/workspace/coordinators/upload-deletion-coordinator";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { projectRef } from "../helpers/public-api-refs";

type Ports = Parameters<typeof createUploadDeletionCoordinator>[0];
const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
const ref = `upload:sha256:${"a".repeat(64)}`;
if (!isUploadRef(ref)) throw new Error("Invalid test reference.");
const upload = { uploadRef: ref, projectRef: scope.projectRef, creatorRef: scope.principalRef, description: "Spectrum",
  byteLength: 3, createdAt: "2026-09-09T00:00:00Z", contentHash: null, finalizedAt: null };
const target = { scope, upload };
function fixture(overrides: Partial<Ports> = {}) {
  const controller = createUploadDeletionController();
  const ports: Ports = {
    controller, signedRequests: createSignedRequestRuntime(),
    preparer: { ...createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }) },
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }),
    readSelectedUpload: () => ({ status: "success", target: { scope, uploadRef: upload.uploadRef }, upload }),
    deleted: vi.fn(),
    deletionIsBlocked: () => false, armTabLocalRecovery: vi.fn(), refreshUploads: vi.fn(), reportOutcome: vi.fn(),
    runUploadDeletion: vi.fn<Ports["runUploadDeletion"]>(async () => ({ status: "committed", httpStatus: 204 })), ...overrides
  };
  return { ports, controller, coordinator: createUploadDeletionCoordinator(ports) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

it("admits one exact target and refreshes only after confirmed deletion", async () => {
  const f = fixture();
  f.coordinator.start(target); f.coordinator.start(target);
  await vi.waitFor(() => expect(f.ports.refreshUploads).toHaveBeenCalledTimes(1));
  expect(f.ports.refreshUploads).toHaveBeenCalledWith(scope);
  expect(f.ports.runUploadDeletion).toHaveBeenCalledTimes(1);
  expect(vi.mocked(f.ports.runUploadDeletion).mock.calls[0]![0].signedRequest.body).toBeUndefined();
  expect(f.ports.runUploadDeletion).toHaveBeenCalledWith(expect.objectContaining({ uploadRef: upload.uploadRef,
    signedRequest: expect.objectContaining({ method: "DELETE", url: `${scope.apiOrigin}/v1/uploads/${upload.uploadRef}` }) }));
  expect(f.controller.read()).toEqual({ status: "idle" });
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(`Upload ${upload.uploadRef}: Deleted.`, "success");
});

it.each(["blocked", "unobserved"])("rejects initial admission when %s", async reason => {
  const f = fixture(reason === "blocked" ? { deletionIsBlocked: () => true } : { readSelectedUpload: () => ({ status: "idle" }) });
  f.coordinator.start(target);
  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.runUploadDeletion).not.toHaveBeenCalled();
});

it.each(["scope", "metadata", "conflict", "credential"])("rechecks %s after signing before sending deletion", async change => {
  let changed = false;
  const f = fixture({
    readScope: () => changed && change === "scope" ? { ...scope, projectRef: projectRef("project:other") } : scope,
    readSelectedUpload: () => changed && change === "metadata" ? { status: "idle" } : { status: "success", target: { scope, uploadRef: upload.uploadRef }, upload },
    deletionIsBlocked: () => changed && change === "conflict",
    readCredential: () => changed && change === "credential" ? { ...credential } : credential
  });
  const prepare = f.ports.preparer.delete;
  const gate = deferred<void>();
  vi.spyOn(f.ports.preparer, "delete").mockImplementation(async input => { await gate.promise; return prepare(input); });
  f.coordinator.start(target);
  changed = true;
  gate.resolve(undefined);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("idle"));
  expect(f.ports.runUploadDeletion).not.toHaveBeenCalled();
  expect(f.ports.armTabLocalRecovery).not.toHaveBeenCalled();
});

it("does not invent an uncertain outcome when recovery arming fails before invocation", async () => {
  const f = fixture({ armTabLocalRecovery: () => { throw new Error("Cannot arm"); } });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.ports.reportOutcome).toHaveBeenCalled());
  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.runUploadDeletion).not.toHaveBeenCalled();
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(expect.stringContaining("No request was sent"), "error");
});

it("keeps recovery after stopping a handed-off request and ignores its late success", async () => {
  const gate = deferred<Awaited<ReturnType<Ports["runUploadDeletion"]>>>();
  const f = fixture({ runUploadDeletion: vi.fn(async () => gate.promise) });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("running"));
  const running = f.controller.read();
  if (running.status !== "running") throw new Error("Expected running deletion.");
  f.coordinator.interrupt(running);
  gate.resolve({ status: "committed", httpStatus: 204 });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(f.controller.read().status).toBe("unconfirmed");
  expect(uploadDeletionHasRecovery(f.controller.read())).toBe(true);
  expect(f.ports.refreshUploads).not.toHaveBeenCalled();
  expect(f.ports.reportOutcome).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(`Upload ${upload.uploadRef}: Stopped waiting.`), "error");
});

it.each([404, 409])("preserves an earlier uncertain outcome after retry HTTP %s", async httpStatus => {
  const run = vi.fn<Ports["runUploadDeletion"]>()
    .mockResolvedValueOnce({ status: "unconfirmed", message: "Response lost." })
    .mockResolvedValue({ status: httpStatus === 409 ? "rejected" : "unconfirmed", httpStatus, message: "Retry result." });
  const f = fixture({ runUploadDeletion: run });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("unconfirmed"));
  const recovery = f.controller.read();
  if (recovery.status !== "unconfirmed") throw new Error("Expected recovery.");
  f.coordinator.retry(recovery);
  await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(f.controller.read().status).toBe("unconfirmed"));
  expect(f.ports.refreshUploads).not.toHaveBeenCalled();
});

it("retries the original target after it leaves the list and the same user reimports credentials", async () => {
  let currentScope = scope;
  const run = vi.fn<Ports["runUploadDeletion"]>().mockResolvedValueOnce({ status: "unconfirmed", message: "Response lost." })
    .mockResolvedValue({ status: "committed", httpStatus: 204 });
  let listed = true;
  const f = fixture({ runUploadDeletion: run, readScope: () => currentScope,
    readSelectedUpload: () => listed ? { status: "success", target: { scope: currentScope, uploadRef: upload.uploadRef }, upload } : { status: "idle" } });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("unconfirmed"));
  const recovery = f.controller.read();
  if (recovery.status !== "unconfirmed") throw new Error("Expected recovery.");
  listed = false;
  currentScope = { ...scope, credentialRevision: 2, projectRef: projectRef("project:other") };
  f.coordinator.retry(recovery);
  expect(run).toHaveBeenCalledTimes(1);
  currentScope = { ...scope, credentialRevision: 2 };
  f.coordinator.retry(recovery);
  await vi.waitFor(() => expect(f.ports.refreshUploads).toHaveBeenCalledTimes(1));
  expect(run.mock.calls[1]![0].signedRequest.url).toBe(run.mock.calls[0]![0].signedRequest.url);
});


it("cancels initial preparation without sending or retaining uncertainty", async () => {
  const f = fixture();
  const gate = deferred<void>();
  const prepare = f.ports.preparer.delete;
  vi.spyOn(f.ports.preparer, "delete").mockImplementation(async input => { await gate.promise; return prepare(input); });
  f.coordinator.start(target);
  const preparing = f.controller.read();
  if (preparing.status !== "preparing") throw new Error("Expected preparation.");
  f.coordinator.interrupt(preparing);
  gate.resolve(undefined);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.runUploadDeletion).not.toHaveBeenCalled();
  expect(f.ports.armTabLocalRecovery).not.toHaveBeenCalled();
});

it("keeps the earlier outcome unconfirmed if retry signing fails", async () => {
  const f = fixture({ runUploadDeletion: vi.fn<Ports["runUploadDeletion"]>(async () => ({ status: "unconfirmed", message: "Response lost." })) });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("unconfirmed"));
  const recovery = f.controller.read();
  if (recovery.status !== "unconfirmed") throw new Error("Expected recovery.");
  vi.spyOn(f.ports.preparer, "delete").mockRejectedValue(new Error("Signing failed"));
  f.coordinator.retry(recovery);
  await vi.waitFor(() => expect(f.controller.read()).toMatchObject({ status: "unconfirmed", message: expect.stringContaining("earlier deletion remains unconfirmed") }));
  expect(f.ports.runUploadDeletion).toHaveBeenCalledTimes(1);
});


it.each(["committed", "rejected", "port-failure"] as const)(
  "preserves %s certainty and releases the request when diagnostics fail", async outcome => {
    const runtime = createSignedRequestRuntime();
    const diagnosticFailure = new Error("Diagnostic subscriber failed");
    const release = vi.fn(runtime.release);
    const f = fixture({
      signedRequests: { ...runtime, release, publishSettlement: () => { throw diagnosticFailure; } },
      runUploadDeletion: vi.fn<Ports["runUploadDeletion"]>(async () => {
        if (outcome === "port-failure") throw new Error("No response received");
        return outcome === "committed" ? { status: "committed", httpStatus: 204 }
          : { status: "rejected", httpStatus: 409, message: "Upload is attached to Jobs." };
      })
    });
    await expect(f.coordinator.start(target)).rejects.toBe(diagnosticFailure);
    expect(f.controller.read().status).toBe(outcome === "port-failure" ? "unconfirmed" : "idle");
    expect(release).toHaveBeenCalledOnce();
    expect(f.ports.runUploadDeletion).toHaveBeenCalledOnce();
    if (outcome === "committed") {
      expect(f.ports.refreshUploads).toHaveBeenCalledOnce();
      expect(f.ports.reportOutcome).toHaveBeenCalledWith(`Upload ${upload.uploadRef}: Deleted.`, "success");
    } else {
      expect(f.ports.refreshUploads).not.toHaveBeenCalled();
    }
  }
);

it("reports list refresh failure without offering to repeat confirmed deletion", async () => {
  const failure = new Error("Refresh could not start");
  const f = fixture({ refreshUploads: () => { throw failure; } });
  await expect(f.coordinator.start(target)).rejects.toBe(failure);
  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(expect.stringMatching(/Upload deleted.*list could not refresh/), "error");
  expect(f.ports.signedRequests.readHistory()[0]?.snapshot.outcome).toMatchObject({ kind: "response", status: 204 });
});

it("does not swallow a notification failure or turn it into deletion uncertainty", async () => {
  const failure = new Error("Notification subscriber failed");
  const f = fixture({ reportOutcome: () => { throw failure; } });
  await expect(f.coordinator.start(target)).rejects.toBe(failure);
  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.refreshUploads).toHaveBeenCalledOnce();
  expect(f.ports.signedRequests.readHistory()[0]?.snapshot.outcome).toMatchObject({ kind: "response", status: 204 });
});


it("still refreshes confirmed deletion when a state observer fails during settlement", async () => {
  const f = fixture();
  const failure = new Error("State observer failed");
  f.controller.subscribe(() => {
    if (f.controller.read().status === "idle") throw failure;
  });
  await expect(f.coordinator.start(target)).rejects.toBe(failure);
  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.refreshUploads).toHaveBeenCalledOnce();
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(`Upload ${upload.uploadRef}: Deleted.`, "success");
});

it("retains the earlier unknown deletion but refuses retries after verified Project purge", async () => {
  const runUploadDeletion = vi.fn<Ports["runUploadDeletion"]>()
    .mockResolvedValueOnce({ status: "unconfirmed", message: "Deletion response lost." })
    .mockImplementation(request => deleteThroughTransport(request, vi.fn(async () => publicProblemResponse(
      UPLOAD_DELETION_OPERATION, 409, { code: "project_purge_in_progress",
        detail: "Permanent removal of this Project has started. Retrying cannot restore it." }))));
  const f = fixture({ runUploadDeletion });
  await f.coordinator.start(target);
  const first = f.controller.read();
  if (first.status !== "unconfirmed") throw new Error("Expected recovery.");
  await f.coordinator.retry(first);
  const blocked = f.controller.read();
  expect(blocked).toMatchObject({ status: "unconfirmed", retry: "blocked", target,
    message: expect.stringContaining("earlier deletion remains unconfirmed") });
  if (blocked.status !== "unconfirmed") throw new Error("Expected recovery.");
  await f.coordinator.retry(blocked);
  expect(runUploadDeletion).toHaveBeenCalledTimes(2);
  expect(f.ports.refreshUploads).not.toHaveBeenCalled();
});

it("refreshes after committed deletion even if selected-detail notification fails", async () => {
  const failure = new Error("Detail subscriber failed");
  const f = fixture({ deleted: () => { throw failure; } });
  await expect(f.coordinator.start(target)).rejects.toBe(failure);
  expect(f.ports.refreshUploads).toHaveBeenCalledOnce();
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(`Upload ${upload.uploadRef}: Deleted.`, "success");
  expect(f.controller.read().status).toBe("idle");
});
