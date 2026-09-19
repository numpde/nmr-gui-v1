import { expect, it, vi } from "vitest";
import { runUploadByteDownload } from "../../../src/api/upload-byte-download";
import type { UploadDownloadGrant } from "../../../src/api/upload-download";
const grant = { uploadRef: `upload:sha256:${"a".repeat(64)}`, downloadUrl: "https://store.test/file",
  capability: "secret-bearer", byteLength: 3, contentHash: `sha256:${"b".repeat(64)}` } as UploadDownloadGrant;
function fixture(bytes: number[] = [1, 2, 3]) {
  const write = vi.fn(), close = vi.fn(), abort = vi.fn();
  const destination = { open: vi.fn(async () => new WritableStream<Uint8Array>({ write, close, abort })) };
  const fetch = vi.fn(async () => new Response(Uint8Array.from(bytes)));
  const controller = new AbortController();
  return { write, close, abort, destination, fetch, controller,
    request: { grant, destination, signal: controller.signal, progress: vi.fn() } };
}
it("streams the complete file and closes only after its declared bytes arrive", async () => {
  const f = fixture();
  expect(await runUploadByteDownload(f.request, f.fetch)).toMatchObject({ status: "saved" });
  expect(f.write).toHaveBeenCalledWith(Uint8Array.of(1, 2, 3), expect.anything());
  expect(f.close).toHaveBeenCalledTimes(1);
  expect(f.fetch).toHaveBeenCalledWith(grant.downloadUrl, expect.objectContaining({
    headers: { Authorization: "Bearer secret-bearer" }, redirect: "error", credentials: "omit", referrerPolicy: "no-referrer"
  }));
});
it.each([[1, 2], [1, 2, 3, 4]])("aborts an incomplete or oversized response %j", async (...bytes) => {
  const f = fixture(bytes);
  expect(await runUploadByteDownload(f.request, f.fetch)).toMatchObject({ status: "failed" });
  expect(f.close).not.toHaveBeenCalled();
  expect(f.abort).toHaveBeenCalledTimes(1);
});
it("does not open a file when the store cannot supply bytes", async () => {
  const f = fixture();
  expect(await runUploadByteDownload(f.request, async () => new Response("missing", { status: 404 })))
    .toMatchObject({ status: "failed", message: expect.stringContaining("404") });
  expect(f.destination.open).not.toHaveBeenCalled();
});
it("aborts a destination whose opening finishes after cancellation", async () => {
  const f = fixture();
  f.destination.open.mockImplementation(async () => {
    f.controller.abort();
    return new WritableStream({ abort: f.abort, close: f.close });
  });
  expect(await runUploadByteDownload(f.request, f.fetch)).toMatchObject({ status: "cancelled" });
  expect(f.abort).toHaveBeenCalledTimes(1);
  expect(f.close).not.toHaveBeenCalled();
});
it("does not close while a destination write remains pending", async () => {
  let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const f = fixture();
  f.destination.open.mockImplementation(async () => new WritableStream({ write: () => gate, close: f.close }));
  const done = runUploadByteDownload(f.request, f.fetch);
  await vi.waitFor(() => expect(f.destination.open).toHaveBeenCalled());
  expect(f.close).not.toHaveBeenCalled();
  finish();
  expect(await done).toMatchObject({ status: "saved" });
});

it("cancels the source when disk writing fails", async () => {
  const cancel = vi.fn();
  const source = new ReadableStream<Uint8Array>({
    pull(controller) { controller.enqueue(Uint8Array.of(1)); }, cancel
  });
  const f = fixture();
  f.destination.open.mockImplementation(async () => new WritableStream({
    write() { throw new Error("disk full"); }, close: f.close
  }));
  expect(await runUploadByteDownload(f.request, async () => new Response(source))).toMatchObject({ status: "failed" });
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(f.close).not.toHaveBeenCalled();
});
it("aborts the file after a source error and does not call it saved after a close error", async () => {
  const f = fixture();
  const source = new ReadableStream<Uint8Array>({ start(controller) { controller.error(new Error("connection lost")); } });
  expect(await runUploadByteDownload(f.request, async () => new Response(source))).toMatchObject({ status: "failed" });
  expect(f.abort).toHaveBeenCalledTimes(1);
  f.destination.open.mockImplementation(async () => new WritableStream({ close() { throw new Error("close failed"); } }));
  expect(await runUploadByteDownload(f.request, f.fetch)).toMatchObject({ status: "failed" });
});
it("cancels the source and aborts the file when stopped during writing", async () => {
  const f = fixture();
  const cancel = vi.fn();
  const source = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(Uint8Array.of(1)); }, cancel });
  f.destination.open.mockImplementation(async () => new WritableStream({
    write: () => f.controller.abort(), abort: f.abort, close: f.close
  }));
  expect(await runUploadByteDownload(f.request, async () => new Response(source))).toMatchObject({ status: "cancelled" });
  expect(cancel).toHaveBeenCalledOnce();
  expect(f.abort).toHaveBeenCalledOnce();
  expect(f.close).not.toHaveBeenCalled();
});
it("stops pulling the whole file while the destination is backpressured", async () => {
  let produced = 0;
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  const f = fixture();
  const source = new ReadableStream<Uint8Array>({ pull(controller) {
    controller.enqueue(Uint8Array.of(++produced));
    if (produced === 32) controller.close();
  } });
  const write = vi.fn(() => gate);
  f.destination.open.mockImplementation(async () => new WritableStream({ write, close: f.close }));
  const done = runUploadByteDownload({ ...f.request, grant: { ...grant, byteLength: 32 } }, async () => new Response(source));
  try {
    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    expect(produced).toBeLessThan(32);
    expect(f.close).not.toHaveBeenCalled();
  } finally { resume(); }
  expect(await done).toMatchObject({ status: "saved" });
});
