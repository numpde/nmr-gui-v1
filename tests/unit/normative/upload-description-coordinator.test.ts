import { runUploadDescriptionUpdate } from "../../../src/api/upload-description-update";
import { publicApiResponse } from "../helpers/public-api-response";
import { expect, it, vi } from "vitest";
import { createApiClient } from "../../../src/api/client";
import { requirePrincipalRef } from "../../../src/api/principal-ref";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { importClientSigningJson } from "../../../src/auth/client-signing-credential";
import { buildRfc9421SigningMaterial, signRfc9421SigningMaterial } from "../../../src/auth/rfc9421-signing";
import { createSignedRequestPreparer } from "../../../src/features/workspace/signed-request-preparation";
import { createSignedRequestRuntime } from "../../../src/features/workspace/signed-request-runtime";
import { createUploadDescriptionController } from "../../../src/features/workspace/upload-description-controller";
import { createUploadDescriptionCoordinator } from "../../../src/features/workspace/coordinators/upload-description-coordinator";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";
import { projectRef } from "../helpers/public-api-refs";

type Ports = Parameters<typeof createUploadDescriptionCoordinator>[0];
const imported = await importClientSigningJson(CLIENT_SIGNING_JSON);
const credential = { ...imported, principalRef: requirePrincipalRef("test principal", imported.principalRef) };
const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: credential.principalRef, projectRef: projectRef("project:alpha") };
const ref = `upload:sha256:${"a".repeat(64)}`;
if (!isUploadRef(ref)) throw new Error("Invalid test reference.");
const upload = { uploadRef: ref, projectRef: scope.projectRef, creatorRef: scope.principalRef, description: "Spectrum",
  byteLength: 3, createdAt: "2026-09-09T00:00:00Z", contentHash: null, finalizedAt: null };
const target = { scope, uploadRef: upload.uploadRef };
function fixture(overrides: Partial<Ports> = {}) {
  const controller = createUploadDescriptionController();
  const ports: Ports = {
    controller, signedRequests: createSignedRequestRuntime(),
    preparer: { ...createSignedRequestPreparer({ buildSigningMaterial: buildRfc9421SigningMaterial, signSigningMaterial: signRfc9421SigningMaterial }) },
    readScope: () => scope, readCredential: () => credential, credentialIsUsable: () => true,
    readApiClient: () => createApiClient({ nmrApiOrigin: scope.apiOrigin }),
    readSelected: () => ({ status: "success", target, upload }),
    acceptMetadata: vi.fn(),
    blocked: () => false, armTabLocalRecovery: vi.fn(), refreshUploads: vi.fn(), reportOutcome: vi.fn(),
    runUploadDescriptionUpdate: vi.fn<Ports["runUploadDescriptionUpdate"]>(async () => ({ status: "success", httpStatus: 200, response: { ...upload, description: "changed" } })), ...overrides
  };
  return { ports, controller, coordinator: createUploadDescriptionCoordinator(ports) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}


function edit(f: ReturnType<typeof fixture>) {
  f.coordinator.edit(target);
  const candidate = f.controller.read();
  if (candidate.status !== "editing") throw new Error("Expected editor");
  f.coordinator.change(candidate, "changed");
  const draft = f.controller.read();
  if (draft.status !== "editing") throw new Error("Expected changed editor");
  return draft;
}
it("saves one description and applies confirmed metadata before refreshing", async () => {
  const f = fixture();
  const draft = edit(f);
  f.coordinator.save(draft); f.coordinator.save(draft);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("idle"));
  expect(f.ports.runUploadDescriptionUpdate).toHaveBeenCalledTimes(1);
  expect(f.ports.acceptMetadata).toHaveBeenCalledWith(target, expect.objectContaining({ description: "changed" }));
  expect(f.ports.refreshUploads).toHaveBeenCalledTimes(1);
  expect(f.ports.armTabLocalRecovery).toHaveBeenCalledTimes(1);
});
it("never retries an uncertain replacement until metadata has been read", async () => {
  const f = fixture({ runUploadDescriptionUpdate: vi.fn<Ports["runUploadDescriptionUpdate"]>(async () => ({ status: "unconfirmed", message: "Response lost." })) });
  f.coordinator.save(edit(f));
  await vi.waitFor(() => expect(f.controller.read().status).toBe("unconfirmed"));
  const uncertain = f.controller.read();
  if (uncertain.status !== "unconfirmed") throw new Error("Expected recovery");
  f.coordinator.save(uncertain);
  expect(f.ports.runUploadDescriptionUpdate).toHaveBeenCalledTimes(1);
  expect(f.ports.acceptMetadata).not.toHaveBeenCalled();
});
it("does not send if deletion starts during signing", async () => {
  const gate = deferred<void>();
  const f = fixture();
  const prepare = f.ports.preparer.json;
  Object.assign(f.ports.preparer, { json: async (input: Parameters<typeof prepare>[0]) => { await gate.promise; return prepare(input); } });
  f.coordinator.save(edit(f));
  Object.assign(f.ports, { blocked: () => true });
  gate.resolve();
  await vi.waitFor(() => expect(f.controller.read().status).toBe("editing"));
  expect(f.ports.runUploadDescriptionUpdate).not.toHaveBeenCalled();
});

it("hands the original signed PATCH through the real transport boundary", async () => {
  const fetch = vi.fn(async () => publicApiResponse(JSON.stringify({
    schema_id: "nmr.upload.metadata.response.v1", upload_ref: upload.uploadRef,
    project_ref: upload.projectRef, creator_ref: upload.creatorRef, description: "changed",
    byte_length: upload.byteLength, created_at: upload.createdAt, content_hash: null, finalized_at: null
  }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } }));
  const f = fixture({ runUploadDescriptionUpdate: request => runUploadDescriptionUpdate(request, fetch) });
  f.coordinator.save(edit(f));
  await vi.waitFor(() => expect(f.controller.read().status).toBe("idle"));
  expect(fetch).toHaveBeenCalledOnce();
  expect(f.ports.acceptMetadata).toHaveBeenCalledWith(target, expect.objectContaining({ description: "changed" }));
});
