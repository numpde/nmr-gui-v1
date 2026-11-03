import { createSelectedUploadController } from "../../../src/features/workspace/selected-upload-controller";
import { expect, it, vi } from "vitest";
import { createApiClient } from "../../../src/api/client";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createUploadDirectoryController } from "../../../src/features/workspace/upload-directory-controller";
import { createUploadListReadCoordinator } from "../../../src/features/workspace/coordinators/upload-list-read-coordinator";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import type { UploadListResult } from "../../../src/api/upload-list";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { parseUploadMetadata } from "../../../src/api/upload-metadata";
import { refreshTarget } from "../../../src/features/workspace/page-target";

it.each([false, true])("cancels the superseded metadata read after publication failure; newer request: %s", async reenter => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1, principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const upload = parseUploadMetadata({ upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: scope.projectRef,
    creator_ref: scope.principalRef, description: "old", byte_length: 3, created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!;
  const controller = createUploadDirectoryController();
  controller.completeRead(controller.beginRead(scope, refreshTarget(scope))!, scope,
    { status: "success", response: { uploads: [upload], nextCursor: null } });
  controller.beginRead(scope, refreshTarget(scope));
  const signedRequests = createSignedRequestRuntime();
  const previous = signedRequests.begin("upload-list");
  let newer: typeof previous | undefined;
  let triggered = false;
  const unsubscribe = controller.subscribe(() => {
    if (triggered || controller.read().status !== "running") return;
    triggered = true;
    if (reenter) {
      newer = signedRequests.begin("upload-list");
      controller.beginRefreshAfterMutation(scope);
    }
    throw new Error("Metadata publication failed");
  });
  const coordinator = createUploadListReadCoordinator({ controller, signedRequests,
    runUploadList: vi.fn(), selectedUploadController: createSelectedUploadController(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }) });
  try {
    expect(() => coordinator.observeMetadata({ scope, uploadRef: upload.uploadRef }, { ...upload, description: "saved" })).toThrow("Metadata publication failed");
    expect(previous.lease.signal.aborted).toBe(true);
    expect(controller.read()).toMatchObject({ status: reenter ? "running" : "error", page: { uploads: [{ ...upload, description: "saved" }] } });
    if (reenter) expect(newer!.lease.signal.aborted).toBe(false);
  } finally { unsubscribe(); signedRequests.cancelAll(); }
});

it.each(["Project", "API", "account", "credential revision"] as const)("does not refresh after the %s changes", async (changed) => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const current = changed === "Project" ? { ...scope, projectRef: projectRef("project:beta") }
    : changed === "API" ? { ...scope, apiOrigin: "https://other.example.test" }
    : changed === "account" ? { ...scope, principalRef: principalRef("principal:other") }
    : { ...scope, credentialRevision: 2 };
  const controller = createUploadDirectoryController();
  const runUploadList = vi.fn();
  const coordinator = createUploadListReadCoordinator({ controller, runUploadList,
    selectedUploadController: createSelectedUploadController(), signedRequests: createSignedRequestRuntime(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => current, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }) });
  coordinator.refreshAfterMutation(scope);
  const upload = parseUploadMetadata({ upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: scope.projectRef,
    creator_ref: scope.principalRef, description: "", byte_length: 3, created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!;
  coordinator.refreshAfterDeletion({ scope, uploadRef: upload.uploadRef });
  expect(controller.read().status).toBe("idle");
  expect(runUploadList).not.toHaveBeenCalled();
});

it("does not refresh a Project with a different credential principal", async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:other"), projectRef: projectRef("project:alpha") };
  const controller = createUploadDirectoryController();
  const coordinator = createUploadListReadCoordinator({ controller, runUploadList: vi.fn(),
    selectedUploadController: createSelectedUploadController(), signedRequests: createSignedRequestRuntime(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }) });
  coordinator.refreshAfterMutation(scope);
  expect(controller.read().status).toBe("idle");
});

it("replaces an in-flight pre-mutation list instead of dropping the mutation refresh", async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1, principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const pending: ((result: UploadListResult) => void)[] = [];
  const controller = createUploadDirectoryController();
  const runUploadList = vi.fn(() => new Promise<UploadListResult>((resolve) => pending.push(resolve)));
  const coordinator = createUploadListReadCoordinator({ controller, runUploadList,
    selectedUploadController: createSelectedUploadController(),
    signedRequests: createSignedRequestRuntime(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin })
  });
  coordinator.refresh();
  await vi.waitFor(() => expect(pending).toHaveLength(1));
  coordinator.refreshAfterMutation(scope);
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  pending[1]!({ status: "success", httpStatus: 200, response: { uploads: [], nextCursor: null } });
  await vi.waitFor(() => expect(controller.read().status).toBe("success"));
  const accepted = controller.read();
  pending[0]!({ status: "network-error", message: "Old pre-mutation failure" });
  await Promise.resolve();
  expect(controller.read()).toBe(accepted);
});

it.each(["available", "unavailable"])("removes a confirmed deletion before a replacement list with credential %s", async availability => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1, principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const metadata = (hex: string) => parseUploadMetadata({ upload_ref: `upload:sha256:${hex.repeat(64)}`, project_ref: scope.projectRef,
    creator_ref: scope.principalRef, description: hex, byte_length: 3, created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!;
  const removed = metadata("a");
  const retained = metadata("b");
  const controller = createUploadDirectoryController();
  controller.completeRead(controller.beginRead(scope, refreshTarget(scope))!, scope, {
    status: "success", response: { uploads: [removed, retained], nextCursor: null }
  });
  const old = controller.beginRead(scope, refreshTarget(scope))!;
  const pending: Array<(result: UploadListResult) => void> = [];
  const signedRequests = createSignedRequestRuntime();
  const coordinator = createUploadListReadCoordinator({ controller, signedRequests,
    runUploadList: vi.fn(() => new Promise<UploadListResult>(resolve => pending.push(resolve))),
    selectedUploadController: createSelectedUploadController(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readCredential: () => availability === "available" ? credential : null,
    credentialIsUsable: () => true, readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }) });
  try {
    coordinator.refreshAfterDeletion({ scope, uploadRef: removed.uploadRef });
    expect(controller.read()).toMatchObject({ page: { uploads: [retained] } });
    controller.completeRead(old, scope, { status: "success", response: { uploads: [removed, retained], nextCursor: null } });
    expect(controller.read()).toMatchObject({ page: { uploads: [retained] } });
    if (availability === "available") {
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      pending[0]!({ status: "network-error", message: "Offline" });
      await vi.waitFor(() => expect(controller.read().status).toBe("error"));
    } else expect(controller.read().status).toBe("error");
    expect(controller.read()).toMatchObject({ page: { uploads: [retained] } });
  } finally {
    signedRequests.cancelAll();
    for (const finish of pending) finish({ status: "network-error", message: "Test complete" });
  }
});

it("does not leave the directory running if a deletion-refresh observer throws", async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1, principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const upload = parseUploadMetadata({ upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: scope.projectRef,
    creator_ref: scope.principalRef, description: "a", byte_length: 3, created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!;
  const controller = createUploadDirectoryController();
  controller.completeRead(controller.beginRead(scope, refreshTarget(scope))!, scope, { status: "success", response: { uploads: [upload], nextCursor: null } });
  const failure = new Error("Directory observer failed");
  let thrown = false;
  controller.subscribe(() => {
    if (!thrown && controller.read().status === "running") { thrown = true; throw failure; }
  });
  const signedRequests = createSignedRequestRuntime();
  const oldRequest = signedRequests.begin("upload-list");
  const coordinator = createUploadListReadCoordinator({ controller, signedRequests,
    runUploadList: vi.fn(), selectedUploadController: createSelectedUploadController(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }) });

  expect(() => coordinator.refreshAfterDeletion({ scope, uploadRef: upload.uploadRef })).toThrow(failure);
  expect(controller.read()).toMatchObject({ status: "error", page: { uploads: [] } });
  expect(oldRequest.lease.signal.aborted).toBe(true);
});

it("does not cancel a newer list request when a deletion-refresh observer reenters and throws", async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1, principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const upload = parseUploadMetadata({ upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: scope.projectRef,
    creator_ref: scope.principalRef, description: "a", byte_length: 3, created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!;
  const controller = createUploadDirectoryController();
  controller.completeRead(controller.beginRead(scope, refreshTarget(scope))!, scope, { status: "success", response: { uploads: [upload], nextCursor: null } });
  const signedRequests = createSignedRequestRuntime();
  const oldRequest = signedRequests.begin("upload-list");
  let newer: ReturnType<typeof signedRequests.begin> | undefined;
  let attempted = false;
  controller.subscribe(() => {
    if (!attempted && controller.read().status === "running") {
      attempted = true;
      controller.beginRefreshAfterMutation(scope);
      newer = signedRequests.begin("upload-list");
      throw new Error("Directory observer failed");
    }
  });
  const coordinator = createUploadListReadCoordinator({ controller, signedRequests,
    runUploadList: vi.fn(), selectedUploadController: createSelectedUploadController(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }) });
  try {
    expect(() => coordinator.refreshAfterDeletion({ scope, uploadRef: upload.uploadRef })).toThrow(/Directory observer failed/u);
    expect(oldRequest.lease.signal.aborted).toBe(true);
    expect(newer?.lease.signal.aborted).toBe(false);
  } finally {
    signedRequests.cancelAll();
  }
});

it.each(["reset", "replacement"])("retires the captured list when deletion publication causes %s", async action => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1, principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const upload = parseUploadMetadata({ upload_ref: `upload:sha256:${"a".repeat(64)}`, project_ref: scope.projectRef,
    creator_ref: scope.principalRef, description: "a", byte_length: 3, created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!;
  const controller = createUploadDirectoryController();
  controller.completeRead(controller.beginRead(scope, refreshTarget(scope))!, scope, { status: "success", response: { uploads: [upload], nextCursor: null } });
  const signedRequests = createSignedRequestRuntime();
  const oldRequest = signedRequests.begin("upload-list");
  let newer: ReturnType<typeof signedRequests.begin> | undefined;
  let attempted = false;
  controller.subscribe(() => {
    if (attempted || controller.read().status !== "running") return;
    attempted = true;
    if (action === "reset") controller.reset();
    else { controller.beginRefreshAfterMutation(scope); newer = signedRequests.begin("upload-list"); }
  });
  const coordinator = createUploadListReadCoordinator({ controller, signedRequests,
    runUploadList: vi.fn(), selectedUploadController: createSelectedUploadController(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }) });
  try {
    coordinator.refreshAfterDeletion({ scope, uploadRef: upload.uploadRef });
    expect(oldRequest.lease.signal.aborted).toBe(true);
    if (action === "replacement") expect(newer?.lease.signal.aborted).toBe(false);
  } finally {
    signedRequests.cancelAll();
  }
});
