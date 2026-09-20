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
      response: { uploadRef: upload.uploadRef, attachmentUrl: `${scope.apiOrigin}/upload/v1/uploads/${ref}/attachment`, capability: "secret-bearer",
        byteLength: 3, contentHash: upload.contentHash, filename: "spectrum.zip", mediaType: "application/zip" } })), ...overrides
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
    uploadRef: upload.uploadRef, attachmentUrl: `${scope.apiOrigin}/upload/v1/uploads/${ref}/attachment`,
    capability: "discarded-secret", byteLength: 3, contentHash: upload.contentHash, filename: "spectrum.zip", mediaType: "application/zip"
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
