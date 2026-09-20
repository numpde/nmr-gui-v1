import { expect, it, vi } from "vitest";
import { createApiClient } from "../../../src/api/client";
import { runUploadByteDownload } from "../../../src/api/upload-byte-download";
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
    chooseFile: vi.fn(async () => ({ status: "chosen" as const, destination: { open: async () => new WritableStream<Uint8Array>() } })),
    runUploadDownloadAccess: vi.fn<Ports["runUploadDownloadAccess"]>(async () => ({ status: "success", httpStatus: 200,
      response: { uploadRef: upload.uploadRef, downloadUrl: "https://store.test/secret-location", capability: "secret-bearer", byteLength: 3, contentHash: upload.contentHash } })),
    runUploadByteDownload: vi.fn<Ports["runUploadByteDownload"]>(async () => ({ status: "saved", message: "File saved." })), ...overrides
  };
  return { ports, controller, coordinator: createUploadDownloadCoordinator(ports) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

it("opens the picker synchronously once and keeps the grant out of state and history", async () => {
  const f = fixture();
  f.coordinator.start(target); f.coordinator.start(target);
  expect(f.ports.chooseFile).toHaveBeenCalledTimes(1);
  expect(f.ports.runUploadDownloadAccess).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(f.controller.read().status).toBe("saved"));
  expect(f.ports.runUploadByteDownload).toHaveBeenCalledTimes(1);
  expect(f.ports.reportOutcome).toHaveBeenCalledExactlyOnceWith(`Upload ${ref}: File saved.`, "success");
  const published = JSON.stringify([f.controller.read(), f.ports.signedRequests.readHistory()]);
  expect(published).not.toContain("secret-bearer");
  expect(published).not.toContain("secret-location");
});
it.each(["cancelled", "unavailable"] as const)("does not authorize when the picker is %s", async status => {
  const f = fixture({ chooseFile: async () => status === "cancelled" ? { status } : { status, message: "Browser cannot save." } });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe(status === "cancelled" ? "cancelled" : "failed"));
  expect(f.ports.runUploadDownloadAccess).not.toHaveBeenCalled();
  if (status === "unavailable") {
    expect(f.controller.read()).toMatchObject({ message: "Browser cannot save." });
    expect(f.ports.reportOutcome).toHaveBeenCalledExactlyOnceWith(`Upload ${ref}: Browser cannot save.`, "error");
  } else expect(f.ports.reportOutcome).not.toHaveBeenCalled();
});
it("ignores an obsolete picker after cancellation and allows a fresh download", async () => {
  const picker = deferred<Awaited<ReturnType<Ports["chooseFile"]>>>();
  const f = fixture({ chooseFile: vi.fn().mockReturnValueOnce(picker.promise).mockResolvedValue({ status: "cancelled" }) });
  f.coordinator.start(target);
  f.coordinator.cancel();
  f.coordinator.start(target);
  picker.resolve({ status: "chosen", destination: { open: vi.fn() } });
  await vi.waitFor(() => expect(f.controller.read().status).toBe("cancelled"));
  expect(f.ports.runUploadDownloadAccess).not.toHaveBeenCalled();
  expect(f.ports.reportOutcome).not.toHaveBeenCalled();
});
it.each(["scope", "selection"])("checks context but lets Upload browsing continue: %s", async change => {
  const picker = deferred<Awaited<ReturnType<Ports["chooseFile"]>>>();
  const f = fixture({ chooseFile: () => picker.promise });
  f.coordinator.start(target);
  Object.assign(f.ports, change === "scope" ? { readScope: () => ({ ...scope, credentialRevision: 2 }) } : { readSelected: () => ({ status: "idle" }) });
  picker.resolve({ status: "chosen", destination: { open: vi.fn() } });
  if (change === "selection") await vi.waitFor(() => expect(f.controller.read().status).toBe("saved"));
  else await new Promise(resolve => setTimeout(resolve, 0));
  expect(f.ports.runUploadDownloadAccess).toHaveBeenCalledTimes(change === "scope" ? 0 : 1);
});

it.each(["cancel", "context"])("joins pending file cleanup before another download after %s", async interruption => {
  const opened = deferred<WritableStream<Uint8Array>>();
  const cleanup = deferred<void>();
  const abort = vi.fn(() => cleanup.promise);
  const open = vi.fn(() => opened.promise);
  const f = fixture({
    chooseFile: vi.fn<Ports["chooseFile"]>(async () => ({ status: "chosen", destination: { open } })),
    runUploadByteDownload: request => runUploadByteDownload(request, async () => new Response(Uint8Array.of(1, 2, 3)))
  });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
  if (interruption === "cancel") f.coordinator.cancel();
  else {
    f.ports.signedRequests.cancel("upload-download");
    f.controller.interrupt();
    Object.assign(f.ports, { readScope: () => undefined });
  }
  f.controller.dismiss();
  Object.assign(f.ports, { readScope: () => scope });
  f.coordinator.start(target);
  expect(f.ports.chooseFile).toHaveBeenCalledOnce();
  opened.resolve(new WritableStream({ abort }));
  await vi.waitFor(() => expect(abort).toHaveBeenCalledOnce());
  f.coordinator.start(target);
  expect(f.ports.chooseFile).toHaveBeenCalledOnce();
  cleanup.resolve();
  await vi.waitFor(() => expect(f.controller.read().status).toBe("cancelled"));
  expect(f.ports.reportOutcome).not.toHaveBeenCalled();
  f.coordinator.start(target);
  expect(f.ports.chooseFile).toHaveBeenCalledTimes(2);
});

it("reports a completed file when closing wins cancellation during a context change", async () => {
  const closing = deferred<void>();
  const close = vi.fn(() => closing.promise);
  const f = fixture({
    chooseFile: vi.fn<Ports["chooseFile"]>(async () => ({
      status: "chosen", destination: { open: async () => new WritableStream({ close }) }
    })),
    runUploadByteDownload: request => runUploadByteDownload(request, async () => new Response(Uint8Array.of(1, 2, 3)))
  });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(close).toHaveBeenCalledOnce());
  f.ports.signedRequests.cancel("upload-download");
  f.controller.interrupt();
  Object.assign(f.ports, { readScope: () => undefined });
  expect(f.controller.read().status).toBe("stopping");
  closing.resolve();
  await vi.waitFor(() => expect(f.controller.read().status).toBe("saved"));
  expect(f.ports.reportOutcome).toHaveBeenCalledExactlyOnceWith(`Upload ${ref}: File saved.`, "success");
});

it("releases a stopping download with uncertain completion when its byte runner throws", async () => {
  const completion = deferred<void>();
  const f = fixture({ runUploadByteDownload: async () => {
    await completion.promise;
    throw new Error("secret-bearer");
  } });
  f.coordinator.start(target);
  await vi.waitFor(() => expect(f.controller.read().status).toBe("downloading"));
  f.coordinator.cancel();
  completion.resolve();
  await vi.waitFor(() => expect(f.controller.read().status).toBe("failed"));
  expect(f.ports.reportOutcome).toHaveBeenCalledExactlyOnceWith(
    expect.stringContaining("File save completion could not be confirmed"), "error"
  );
  expect(JSON.stringify([f.controller.read(), vi.mocked(f.ports.reportOutcome).mock.calls])).not.toContain("secret-bearer");
});
