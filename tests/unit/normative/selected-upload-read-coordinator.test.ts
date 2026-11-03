import { expect, it, vi } from "vitest";
import { createApiClient } from "../../../src/api/client";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createSelectedUploadController } from "../../../src/features/workspace/selected-upload-controller";
import { createSelectedUploadReadCoordinator } from "../../../src/features/workspace/coordinators/selected-upload-read-coordinator";
import { createUploadDirectoryController } from "../../../src/features/workspace/upload-directory-controller";
import { createUploadListReadCoordinator } from "../../../src/features/workspace/coordinators/upload-list-read-coordinator";
import { refreshTarget } from "../../../src/features/workspace/page-target";
import { parseUploadMetadata } from "../../../src/api/upload-metadata";
import type { UploadListResult } from "../../../src/api/upload-list";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import type { UploadReadResult } from "../../../src/api/upload-read";
import { projectRef } from "../helpers/public-api-refs";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";

it("settles immediate detail-to-list reconciliation without retriggering reads", async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const upload = parseUploadMetadata({ upload_ref: `upload:sha256:${"a".repeat(64)}`,
    project_ref: scope.projectRef, creator_ref: scope.principalRef, description: "old", byte_length: 3,
    created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!;
  const changed = { ...upload, description: "updated" };
  const directory = createUploadDirectoryController();
  directory.completeRead(directory.beginRead(scope, refreshTarget(scope))!, scope, {
    status: "success", response: { uploads: [upload], nextCursor: null }
  });
  const selected = createSelectedUploadController();
  const acceptSelectedMetadata = vi.spyOn(selected, "acceptMetadata");
  const signedRequests = createSignedRequestRuntime();
  const preparer = createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial });
  const pendingLists: ((result: UploadListResult) => void)[] = [];
  const runUploadList = vi.fn(() => new Promise<UploadListResult>(resolve => pendingLists.push(resolve)));
  const runUploadRead = vi.fn(async (): Promise<UploadReadResult> => ({ status: "success", httpStatus: 200, response: changed }));
  const common = { signedRequests, preparer, readScope: () => scope, readCredential: () => credential,
    credentialIsUsable: () => true, readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }) };
  const list = createUploadListReadCoordinator({ ...common, controller: directory, selectedUploadController: selected, runUploadList });
  const details = createSelectedUploadReadCoordinator({ ...common, controller: selected, runUploadRead,
    blocked: () => false, selected: vi.fn(), observed: vi.fn(), reportIssue: vi.fn(), reconcileDirectory: list.observeMetadata });

  list.refresh();
  await vi.waitFor(() => expect(pendingLists).toHaveLength(1));
  details.select({ scope, uploadRef: upload.uploadRef });
  await vi.waitFor(() => expect(pendingLists).toHaveLength(2));
  pendingLists[1]!({ status: "success", httpStatus: 200, response: { uploads: [changed], nextCursor: null } });
  await vi.waitFor(() => expect(directory.read()).toMatchObject({ status: "success", page: { uploads: [changed] } }));
  pendingLists[0]!({ status: "success", httpStatus: 200, response: { uploads: [upload], nextCursor: null } });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(directory.read()).toMatchObject({ status: "success", page: { uploads: [changed] } });
  expect(selected.read()).toMatchObject({ status: "success", upload: changed });
  expect(acceptSelectedMetadata).toHaveBeenCalledOnce();
  expect(runUploadRead).toHaveBeenCalledTimes(1);
  expect(runUploadList).toHaveBeenCalledTimes(2);
});

it.each(["publication", "observation", "scope", "failure", "signing"])("does not propagate a stale detail after selection changes during %s", async (phase) => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const upload = parseUploadMetadata({ upload_ref: `upload:sha256:${"a".repeat(64)}`,
    project_ref: scope.projectRef, creator_ref: scope.principalRef, description: "old", byte_length: 3,
    created_at: "2026-09-09T00:00:00Z", content_hash: null, finalized_at: null })!;
  const controller = createSelectedUploadController();
  let currentScope = scope;
  const reconcileDirectory = vi.fn();
  const reportIssue = vi.fn();
  const observed = vi.fn(() => {
    if (phase === "observation") controller.reset();
    if (phase === "scope") currentScope = { ...scope, projectRef: projectRef("project:other") };
  });
  controller.subscribe(() => {
    const status = controller.read().status;
    if ((phase === "publication" && status === "success") || ((phase === "failure" || phase === "signing") && status === "error")) controller.reset();
  });
  const preparer = createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial });
  const coordinator = createSelectedUploadReadCoordinator({ controller, reconcileDirectory, observed,
    blocked: () => false, selected: vi.fn(), reportIssue,
    runUploadRead: vi.fn(async (): Promise<UploadReadResult> => phase === "failure"
      ? { status: "network-error", message: "Unavailable" } : { status: "success", httpStatus: 200, response: upload }),
    signedRequests: createSignedRequestRuntime(),
    preparer: phase === "signing" ? { ...preparer, get: async () => { throw new Error("signing failed"); } } : preparer,
    readScope: () => currentScope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }) });

  coordinator.select({ scope, uploadRef: upload.uploadRef });
  await vi.waitFor(() => expect(controller.read().status).toBe(phase === "scope" ? "success" : "idle"));
  expect(reconcileDirectory).not.toHaveBeenCalled();
  expect(observed).toHaveBeenCalledTimes(phase === "observation" || phase === "scope" ? 1 : 0);
  expect(reportIssue).not.toHaveBeenCalled();
});

it("selects off-page Uploads and rejects a previous target response", async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1, principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const pending: ((result: UploadReadResult) => void)[] = [];
  const reportIssue = vi.fn();
  const controller = createSelectedUploadController();
  const runUploadRead = vi.fn(() => new Promise<UploadReadResult>((resolve) => pending.push(resolve)));
  const coordinator = createSelectedUploadReadCoordinator({ reportIssue, controller, runUploadRead, blocked: () => false, selected: vi.fn(), observed: vi.fn(), reconcileDirectory: vi.fn(),
    signedRequests: createSignedRequestRuntime(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin })
  });
  const uploadRef = `upload:sha256:${"a".repeat(64)}` as import("../../../src/api/upload-metadata").UploadRef;
  coordinator.select({ scope, uploadRef });
  await vi.waitFor(() => expect(pending).toHaveLength(1));
  coordinator.select({ scope, uploadRef: `upload:sha256:${"b".repeat(64)}` as typeof uploadRef });
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  pending[1]!({ status: "network-error", message: "Second Upload unavailable" });
  await vi.waitFor(() => expect(controller.read().status).toBe("error"));
  const accepted = controller.read();
  pending[0]!({ status: "network-error", message: "Old pre-mutation failure" });
  await Promise.resolve();
  expect(controller.read()).toBe(accepted);
  expect(reportIssue).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Second Upload unavailable"));
});

it.each(["publication", "selection"])("keeps the newer Upload request when selection changes during %s", async (phase) => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const ref = (hex: string) => `upload:sha256:${hex.repeat(64)}` as import("../../../src/api/upload-metadata").UploadRef;
  const first = { scope, uploadRef: ref("a") };
  const next = { scope, uploadRef: ref("b") };
  const controller = createSelectedUploadController();
  let coordinator: ReturnType<typeof createSelectedUploadReadCoordinator>;
  const signedRequests = createSignedRequestRuntime();
  const pending: Array<(result: UploadReadResult) => void> = [];
  const runUploadRead = vi.fn((_request: Parameters<typeof import("../../../src/api/upload-read").runUploadRead>[0]) => {
    return new Promise<UploadReadResult>(resolve => pending.push(resolve));
  });
  controller.subscribe(() => {
    const state = controller.read();
    if (phase === "publication" && state.status === "running" && state.target === first) coordinator.select(next);
  });
  coordinator = createSelectedUploadReadCoordinator({ controller, runUploadRead,
    blocked: () => false, observed: vi.fn(), reportIssue: vi.fn(), reconcileDirectory: vi.fn(),
    selected: target => { if (phase === "selection" && target === first) coordinator.select(next); },
    signedRequests,
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }) });
  try {
    coordinator.select(first);
    await vi.waitFor(() => expect(runUploadRead.mock.calls.some(([request]) => request.uploadRef === next.uploadRef)).toBe(true));
    const nextRequest = runUploadRead.mock.calls.find(([request]) => request.uploadRef === next.uploadRef)?.[0];
    expect(nextRequest?.signal.aborted).toBe(false);
    expect(runUploadRead.mock.calls.some(([request]) => request.uploadRef === first.uploadRef)).toBe(false);
  } finally {
    signedRequests.cancelAll();
    for (const finish of pending) finish({ status: "network-error", message: "Test complete" });
  }
});

it("does not send a selection replaced while signing", async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const controller = createSelectedUploadController();
  const preparer = createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial,
    signSigningMaterial: signRfc9421SigningMaterial });
  const releases: (() => void)[] = [];
  const runUploadRead = vi.fn(async (_request: Parameters<typeof import("../../../src/api/upload-read").runUploadRead>[0]): Promise<UploadReadResult> => ({ status: "network-error", message: "Offline" }));
  const coordinator = createSelectedUploadReadCoordinator({ reportIssue: vi.fn(), controller, runUploadRead, blocked: () => false, selected: vi.fn(), observed: vi.fn(), reconcileDirectory: vi.fn(),
    signedRequests: createSignedRequestRuntime(),
    preparer: { ...preparer, get: async (input) => {
      await new Promise<void>(resolve => releases.push(resolve));
      return preparer.get(input);
    } },
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin })
  });
  const ref = (hex: string) => `upload:sha256:${hex.repeat(64)}` as import("../../../src/api/upload-metadata").UploadRef;
  coordinator.select({ scope, uploadRef: ref("a") });
  await vi.waitFor(() => expect(releases).toHaveLength(1));
  coordinator.select({ scope, uploadRef: ref("b") });
  await vi.waitFor(() => expect(releases).toHaveLength(2));
  releases[0]!();
  releases[1]!();
  await vi.waitFor(() => expect(controller.read().status).toBe("error"));
  expect(runUploadRead).toHaveBeenCalledTimes(1);
  expect(runUploadRead.mock.calls[0]?.[0].uploadRef).toBe(ref("b"));
});
