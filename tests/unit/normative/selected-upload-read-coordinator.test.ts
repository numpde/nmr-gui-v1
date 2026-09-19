import { expect, it, vi } from "vitest";
import { createApiClient } from "../../../src/api/client";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createSelectedUploadController } from "../../../src/features/workspace/selected-upload-controller";
import { createSelectedUploadReadCoordinator } from "../../../src/features/workspace/coordinators/selected-upload-read-coordinator";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import type { UploadReadResult } from "../../../src/api/upload-read";
import { projectRef } from "../helpers/public-api-refs";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";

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
