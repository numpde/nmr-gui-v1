import { createSelectedUploadController } from "../../../src/features/workspace/selected-upload-controller";
import { createSelectedUploadReadCoordinator } from "../../../src/features/workspace/coordinators/selected-upload-read-coordinator";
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
    onUpdateEvent: vi.fn(), requireRefresh: vi.fn(),
    blocked: () => false, armTabLocalRecovery: vi.fn(), reportOutcome: vi.fn(),
    runUploadDescriptionUpdate: vi.fn<Ports["runUploadDescriptionUpdate"]>(async () => ({ status: "success", httpStatus: 200, response: { ...upload, description: "changed" } })), ...overrides
  };
  return { ports, controller, coordinator: createUploadDescriptionCoordinator(ports) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}


it("saves one description and reports confirmed metadata to the shared policy", async () => {
  const f = fixture();
  f.coordinator.save(target, "changed"); f.coordinator.save(target, "changed");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("idle"));
  expect(f.ports.runUploadDescriptionUpdate).toHaveBeenCalledTimes(1);
  expect(f.ports.onUpdateEvent).toHaveBeenCalledExactlyOnceWith({ kind: "upload-description-saved", target, upload: expect.objectContaining({ description: "changed" }) });
  expect(f.ports.armTabLocalRecovery).toHaveBeenCalledTimes(1);
});
it("never retries an uncertain replacement until metadata has been read", async () => {
  const f = fixture({ runUploadDescriptionUpdate: vi.fn<Ports["runUploadDescriptionUpdate"]>(async () => ({ status: "unconfirmed", message: "Response lost." })) });
  f.coordinator.save(target, "changed");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("unconfirmed"));
  const uncertain = f.controller.read();
  if (uncertain.status !== "unconfirmed") throw new Error("Expected recovery");
  f.coordinator.save(target, "changed");
  expect(f.ports.runUploadDescriptionUpdate).toHaveBeenCalledTimes(1);
  expect(f.ports.onUpdateEvent).not.toHaveBeenCalled();
});

it("reports the confirmed save honestly if updating its views throws", async () => {
  const f = fixture({ onUpdateEvent: () => { throw new Error("View failed"); } });
  f.coordinator.save(target, "changed");
  await vi.waitFor(() => expect(f.ports.reportOutcome).toHaveBeenCalledWith(
    expect.stringContaining("Description saved, but"), "error"));
  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.runUploadDescriptionUpdate).toHaveBeenCalledOnce();
});
it("does not send if deletion starts during signing", async () => {
  const gate = deferred<void>();
  const f = fixture();
  const prepare = f.ports.preparer.json;
  Object.assign(f.ports.preparer, { json: async (input: Parameters<typeof prepare>[0]) => { await gate.promise; return prepare(input); } });
  f.coordinator.save(target, "changed");
  Object.assign(f.ports, { blocked: () => true });
  gate.resolve();
  await vi.waitFor(() => expect(f.controller.read().status).toBe("idle"));
  expect(f.ports.runUploadDescriptionUpdate).not.toHaveBeenCalled();
});

it("hands the original signed PATCH through the real transport boundary", async () => {
  const fetch = vi.fn(async () => publicApiResponse(JSON.stringify({
    schema_id: "nmr.upload.metadata.response.v1", upload_ref: upload.uploadRef,
    project_ref: upload.projectRef, creator_ref: upload.creatorRef, description: "changed",
    byte_length: upload.byteLength, created_at: upload.createdAt, content_hash: null, finalized_at: null
  }), { status: 200, headers: { "content-type": "application/json", "cache-control": "no-store" } }));
  const f = fixture({ runUploadDescriptionUpdate: request => runUploadDescriptionUpdate(request, fetch) });
  f.coordinator.save(target, "changed");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("idle"));
  expect(fetch).toHaveBeenCalledOnce();
  expect(f.ports.onUpdateEvent).toHaveBeenCalledExactlyOnceWith({ kind: "upload-description-saved", target, upload: expect.objectContaining({ description: "changed" }) });
});

it("invalidates retained metadata before forgetting an uncertain replacement", async () => {
  const f = fixture({ runUploadDescriptionUpdate: vi.fn<Ports["runUploadDescriptionUpdate"]>(async () => ({ status: "unconfirmed", message: "Response lost." })) });
  f.coordinator.save(target, "changed");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("unconfirmed"));
  const recovery = f.controller.read();
  if (recovery.status !== "unconfirmed") throw new Error("Expected recovery");
  f.coordinator.discard(recovery);
  expect(f.ports.requireRefresh).toHaveBeenCalledWith(target);
  expect(f.controller.read().status).toBe("idle");
});

it("does not revive a preparation after selecting away and back before signing completes", async () => {
  const selected = createSelectedUploadController();
  selected.complete(selected.begin(target)!, scope, { status: "success", response: upload });
  const gate = deferred<void>();
  const prepared = deferred<void>();
  const f = fixture({ readSelected: selected.read });
  const prepare = f.ports.preparer.json;
  Object.assign(f.ports.preparer, { json: async (input: Parameters<typeof prepare>[0]) => {
    await gate.promise;
    const signed = await prepare(input);
    prepared.resolve();
    return signed;
  } });
  const reads = createSelectedUploadReadCoordinator({ reportIssue: vi.fn(),
    ...f.ports, controller: selected, selected: f.coordinator.selectionChanged,
    observed: f.controller.observe, reconcileDirectory: vi.fn(),
    runUploadRead: async request => ({ status: "success", httpStatus: 200,
      response: { ...upload, uploadRef: request.uploadRef } })
  });
  f.coordinator.save(target, "changed");
  reads.select({ ...target, uploadRef: `upload:sha256:${"b".repeat(64)}` as typeof target.uploadRef });
  reads.select(target);
  await vi.waitFor(() => expect(selected.read().status).toBe("success"));
  gate.resolve();
  await prepared.promise;
  await Promise.resolve();
  expect(f.ports.runUploadDescriptionUpdate).not.toHaveBeenCalled();
  expect(f.controller.read().status).toBe("idle");
});

it("reports invalid explicit input once without beginning signing", () => {
  const f = fixture();
  const prepare = vi.spyOn(f.ports.preparer, "json");
  f.coordinator.save(target, "\u0000");
  expect(prepare).not.toHaveBeenCalled();
  expect(f.controller.read().status).toBe("idle");
  expect(f.ports.reportOutcome).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("Upload description is invalid"), "error");
});

it("reports stopping a handed-off request only once, independently of the late result", async () => {
  const result = deferred<Awaited<ReturnType<Ports["runUploadDescriptionUpdate"]>>>();
  const f = fixture({ runUploadDescriptionUpdate: () => result.promise });
  f.coordinator.save(target, "changed");
  await vi.waitFor(() => expect(f.controller.read().status).toBe("running"));
  const attempt = f.controller.read();
  if (attempt.status !== "running") throw new Error("Expected running update");
  f.coordinator.interrupt(attempt);
  f.coordinator.interrupt(attempt);
  result.resolve({ status: "success", httpStatus: 200, response: upload });
  await Promise.resolve();
  expect(f.ports.reportOutcome).toHaveBeenCalledTimes(1);
  expect(f.controller.read().status).toBe("unconfirmed");
});
