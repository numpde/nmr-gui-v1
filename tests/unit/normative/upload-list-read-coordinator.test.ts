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
