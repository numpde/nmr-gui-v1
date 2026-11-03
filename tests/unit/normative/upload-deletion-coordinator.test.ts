import { workspaceUpdatePorts } from "../helpers/workspace-update-ports";
import { applyWorkspaceUpdateEvent } from "../../../src/features/workspace/workspace-update-policy";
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
import { selectionTarget } from "../../../src/features/workspace/selection-target";
import { createUploadDirectoryController } from "../../../src/features/workspace/upload-directory-controller";
import { createSelectedUploadController } from "../../../src/features/workspace/selected-upload-controller";
import { refreshTarget } from "../../../src/features/workspace/page-target";

type Ports = Parameters<typeof createUploadDeletionCoordinator>[0] & {
  refreshUploads: (target: import("../../../src/features/workspace/selected-upload-state").SelectedUploadTarget) => void;
  deleted: (target: import("../../../src/features/workspace/selected-upload-state").SelectedUploadTarget) => void;
};
const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
const ref = `upload:sha256:${"a".repeat(64)}`;
if (!isUploadRef(ref)) throw new Error("Invalid test reference.");
const upload = { uploadRef: ref, projectRef: scope.projectRef, creatorRef: scope.principalRef, description: "Spectrum",
  byteLength: 3, createdAt: "2026-09-09T00:00:00Z", contentHash: null, finalizedAt: null };
const target = { scope, upload };
const selectedTarget = { scope, uploadRef: upload.uploadRef };
function fixture(overrides: Partial<Ports> = {}) {
  const controller = createUploadDeletionController();
  const ports: Ports = {
    controller, signedRequests: createSignedRequestRuntime(),
    onUpdateEvent: event => applyWorkspaceUpdateEvent(event, workspaceUpdatePorts({
      readProjectScope: () => ports.readScope(), readProjectSelection: () => ports.readProjectSelection(),
      readSelectedUpload: () => ports.readSelectedUpload(),
      refreshUploadsAfterDeletion: target => ports.refreshUploads(target),
      deleteSelectedUpload: target => ports.deleted(target),
      captureUploadReadCancellation: () => ports.signedRequests.captureCancellation("upload-read"),
      reportOutcome: (message, tone) => ports.reportOutcome(message, tone)
    })),
    preparer: { ...createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }) },
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readProjectSelection: () => projectSelection,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }),
    readSelectedUpload: () => ({ status: "success", target: selectedTarget, upload }),
    deleted: vi.fn(),
    deletionIsBlocked: () => false, armTabLocalRecovery: vi.fn(), refreshUploads: vi.fn(), reportOutcome: vi.fn(),
    runUploadDeletion: vi.fn<Ports["runUploadDeletion"]>(async () => ({ status: "committed", httpStatus: 204 })), ...overrides
  };
  return { ports, controller, coordinator: createUploadDeletionCoordinator(ports) };
}
const projectSelection = selectionTarget(scope, scope.projectRef);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

it("admits one exact target and refreshes only after confirmed deletion", async () => {
  const f = fixture();
  f.coordinator.start(target); f.coordinator.start(target);
  await vi.waitFor(() => expect(f.ports.refreshUploads).toHaveBeenCalledTimes(1));
  expect(f.ports.refreshUploads).toHaveBeenCalledWith({ scope, uploadRef: upload.uploadRef });
  expect(f.ports.runUploadDeletion).toHaveBeenCalledTimes(1);
  expect(vi.mocked(f.ports.runUploadDeletion).mock.calls[0]![0].signedRequest.body).toBeUndefined();
  expect(f.ports.runUploadDeletion).toHaveBeenCalledWith(expect.objectContaining({ uploadRef: upload.uploadRef,
    signedRequest: expect.objectContaining({ method: "DELETE", url: `${scope.apiOrigin}/v1/uploads/${upload.uploadRef}` }) }));
  expect(f.controller.read()).toEqual({ status: "idle" });
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(`Upload ${upload.uploadRef}: Deleted.`, "success");
});

it("does not clear a reselected Project after the directory follow-up changes its selection lifetime", async () => {
  let selection = projectSelection;
  const deleted = vi.fn();
  const f = fixture({ readProjectSelection: () => selection, deleted, refreshUploads: () => { selection = { ...selection }; } });
  await f.coordinator.start(target);
  expect(deleted).not.toHaveBeenCalled();
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(`Upload ${upload.uploadRef}: Deleted.`, "success");
});

it("does not apply deletion effects after settlement reselects the Project", async () => {
  let selection = projectSelection;
  const f = fixture({ readProjectSelection: () => selection });
  f.controller.subscribe(() => { if (f.controller.read().status === "committed") selection = { ...selection }; });
  await f.coordinator.start(target);
  expect(f.ports.deleted).not.toHaveBeenCalled();
  expect(f.ports.refreshUploads).not.toHaveBeenCalled();
  expect(f.ports.reportOutcome).toHaveBeenCalledWith(`Upload ${upload.uploadRef}: Deleted.`, "success");
});

it("clears a reselected Upload when that exact reference was confirmed deleted", async () => {
  let selected = selectedTarget;
  const deleted = vi.fn();
  const f = fixture({ deleted, readSelectedUpload: () => ({ status: "success", target: selected, upload }),
    refreshUploads: () => { selected = { ...selected }; } });
  await f.coordinator.start(target);
  expect(deleted).toHaveBeenCalledOnce();
});

it("does not clear a different Upload selected during deletion", async () => {
  const otherRef = `upload:sha256:${"b".repeat(64)}`;
  if (!isUploadRef(otherRef)) throw new Error("Invalid test reference.");
  let selected = selectedTarget;
  let selectedUpload = upload;
  const deleted = vi.fn();
  const f = fixture({ deleted, readSelectedUpload: () => ({ status: "success", target: selected, upload: selectedUpload }),
    refreshUploads: () => { selected = { scope, uploadRef: otherRef }; selectedUpload = { ...upload, uploadRef: otherRef }; } });
  await f.coordinator.start(target);
  expect(deleted).not.toHaveBeenCalled();
});

it.each(["no replacement", "replacement"])("retires only the deleted Upload detail read with %s", async (mode) => {
  const signedRequests = createSignedRequestRuntime();
  const old = signedRequests.begin("upload-read");
  let newer: ReturnType<typeof signedRequests.begin> | undefined;
  const f = fixture({ signedRequests, deleted: () => {
    if (mode === "replacement") newer = signedRequests.begin("upload-read");
  } });
  try {
    await f.coordinator.start(target);
    expect(old.lease.signal.aborted).toBe(true);
    if (mode === "replacement") expect(newer?.lease.signal.aborted).toBe(false);
  } finally {
    signedRequests.cancelAll();
  }
});

it("removes the directory entry before publishing selected-Upload deletion", async () => {
  const order: string[] = [];
  const f = fixture({ refreshUploads: () => { order.push("directory"); }, deleted: () => { order.push("selection"); } });
  await f.coordinator.start(target);
  expect(order).toEqual(["directory", "selection"]);
});

it("does not admit another deletion while confirmed effects are being reconciled", async () => {
  let nested: Promise<void> | undefined;
  let attempted = false;
  const f = fixture({ refreshUploads: () => {
    if (!attempted) { attempted = true; nested = f.coordinator.start(target); }
  } });

  await f.coordinator.start(target);
  if (nested !== undefined) await nested;

  expect(attempted).toBe(true);
  expect(f.ports.runUploadDeletion).toHaveBeenCalledOnce();
});

it("does not turn a confirmed deletion into recovery when interrupted during reconciliation", async () => {
  const f = fixture();
  let running: import("../../../src/features/workspace/upload-deletion-state").UploadDeletionAttempt | undefined;
  f.controller.subscribe(() => {
    const state = f.controller.read();
    if (state.status === "running") running = state;
    if (state.status === "committed" && running !== undefined) f.coordinator.interrupt(running);
  });

  await f.coordinator.start(target);

  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.refreshUploads).toHaveBeenCalledOnce();
  expect(f.ports.reportOutcome).not.toHaveBeenCalledWith(expect.stringContaining("unconfirmed"), "error");
});

it("reconciles a confirmed deletion even when its committed-state observer throws", async () => {
  const f = fixture();
  const failure = new Error("Commit observer failed");
  f.controller.subscribe(() => { if (f.controller.read().status === "committed") throw failure; });

  await expect(f.coordinator.start(target)).rejects.toBe(failure);

  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.refreshUploads).toHaveBeenCalledOnce();
  expect(f.ports.deleted).toHaveBeenCalledOnce();
});

it("preserves both directory and selected-Upload failures after confirmed deletion", async () => {
  const directoryFailure = new Error("Directory failed");
  const selectionFailure = new Error("Selection failed");
  const f = fixture({ refreshUploads: () => { throw directoryFailure; }, deleted: () => { throw selectionFailure; } });
  const result = f.coordinator.start(target);
  await expect(result).rejects.toMatchObject({ errors: [directoryFailure, selectionFailure] });
  expect(f.controller.read().status).toBe("idle");
});

it("cannot reselect a confirmed-deleted Upload from the directory during selection publication", async () => {
  const directory = createUploadDirectoryController();
  directory.completeRead(directory.beginRead(scope, refreshTarget(scope))!, scope, {
    status: "success", response: { uploads: [upload], nextCursor: null }
  });
  const selected = createSelectedUploadController();
  selected.complete(selected.begin(selectedTarget)!, scope, { status: "success", response: upload });
  selected.subscribe(() => {
    if (selected.read().status !== "idle") return;
    const state = directory.read();
    if (state.status !== "idle" && state.page.uploads.some(item => item.uploadRef === upload.uploadRef)) selected.begin(selectedTarget);
  });
  const f = fixture({ readSelectedUpload: selected.read, deleted: selected.acceptDeletion,
    refreshUploads: ({ scope: targetScope, uploadRef }) => {
      const attempt = directory.beginRefreshAfterDeletion(targetScope, uploadRef);
      directory.completeRead(attempt, targetScope, { status: "invalid", message: "Offline" });
    } });

  await f.coordinator.start(target);

  expect(selected.read().status).toBe("idle");
  expect(directory.read()).toMatchObject({ status: "error", page: { uploads: [] } });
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
