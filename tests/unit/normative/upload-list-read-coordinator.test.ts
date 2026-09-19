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
import { projectRef } from "../helpers/public-api-refs";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";

it("replaces an in-flight pre-mutation list instead of dropping the mutation refresh", async () => {
  const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
  const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1, principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
  const pending: ((result: UploadListResult) => void)[] = [];
  const controller = createUploadDirectoryController();
  const runUploadList = vi.fn(() => new Promise<UploadListResult>((resolve) => pending.push(resolve)));
  const coordinator = createUploadListReadCoordinator({ controller, runUploadList,
    selectedUploadController: createSelectedUploadController(), observeDescription: vi.fn(),
    signedRequests: createSignedRequestRuntime(),
    preparer: createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }),
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin })
  });
  coordinator.refresh();
  await vi.waitFor(() => expect(pending).toHaveLength(1));
  coordinator.refreshAfterMutation();
  await vi.waitFor(() => expect(pending).toHaveLength(2));
  pending[1]!({ status: "success", httpStatus: 200, response: { uploads: [], nextCursor: null } });
  await vi.waitFor(() => expect(controller.read().status).toBe("success"));
  const accepted = controller.read();
  pending[0]!({ status: "network-error", message: "Old pre-mutation failure" });
  await Promise.resolve();
  expect(controller.read()).toBe(accepted);
});
