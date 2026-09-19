/** Streams complete Upload bytes to the chosen file; backpressure bounds memory independently of file size. */
import type { UploadDownloadGrant } from "./upload-download";

export type UploadDownloadDestination = Readonly<{ open: () => Promise<WritableStream<Uint8Array>> }>;
export type UploadByteDownloadResult = Readonly<{ status: "saved" | "failed" | "cancelled"; message: string }>;

export async function runUploadByteDownload(request: Readonly<{
  grant: UploadDownloadGrant; destination: UploadDownloadDestination; signal: AbortSignal;
  progress: (received: number) => void;
}>, fetchImpl: typeof fetch = globalThis.fetch): Promise<UploadByteDownloadResult> {
  const { grant, signal } = request;
  let source: ReadableStream<Uint8Array> | null = null;
  let destination: WritableStream<Uint8Array> | undefined;
  let piping = false;
  let failure = "The download could not finish. Check the connection and chosen file, then try again.";
  try {
    const response = await fetchImpl(grant.downloadUrl, {
      method: "GET", headers: { Authorization: `Bearer ${grant.capability}` },
      credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer", signal
    });
    source = response.body;
    if (response.status !== 200 || source === null) {
      failure = `The Upload store returned HTTP ${response.status} without the complete file. Download was not saved.`;
      throw new Error(failure);
    }
    signal.throwIfAborted();
    failure = "The selected file could not be opened for writing. Choose a writable location and try again.";
    destination = await request.destination.open();
    signal.throwIfAborted();
    let received = 0;
    let lastPercent = -1;
    const count = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (chunk.byteLength > grant.byteLength - received) {
          failure = "The store sent more bytes than this Upload declares. The file was not completed.";
          throw new Error(failure);
        }
        received += chunk.byteLength;
        controller.enqueue(chunk);
        const percent = Math.floor(received / grant.byteLength * 100);
        if (percent !== lastPercent) { lastPercent = percent; request.progress(received); }
      },
      flush() {
        if (received !== grant.byteLength) {
          failure = "The file transfer ended before all Upload bytes arrived. The file was not completed.";
          throw new Error(failure);
        }
      }
    });
    failure = "Downloading or writing the file failed. Save completion was not confirmed; check the chosen file before using it.";
    piping = true;
    await source.pipeThrough(count).pipeTo(destination, { signal });
    return { status: "saved", message: "File saved." };
  } catch {
    if (!piping) {
      await Promise.allSettled([source?.cancel(), destination?.abort()]);
    }
    return signal.aborted
      ? { status: "cancelled", message: "Download stopped. Check the chosen file before using it." }
      : { status: "failed", message: failure };
  }
}
