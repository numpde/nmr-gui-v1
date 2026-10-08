import { BlobReader, configure, ZipWriter, type Entry } from "@zip.js/zip.js";
import { utf8ByteLength } from "../../protocol/unicode";
import { UploadPreparationError } from "./upload-drop";

// Inline codecs share a pool too. Recompression's queued reader/writer partner
// must make progress when a single core supplies only one codec slot.
configure({ workerStarvationTimeout: 0 });

export const MAX_PREPARED_ZIP_BYTES = 0xffff_ffff;
export type AddUploadZipEntry = (
  name: string,
  data: Blob | ReadableStream<Uint8Array> | undefined,
  entry?: Entry
) => Promise<void>;

/** Own a provisional ZIP; expose it only after every producer and writer operation succeeds. */
export async function writeUploadZip(
  produce: (add: AddUploadZipEntry) => Promise<void>,
  signal: AbortSignal,
  comment?: Uint8Array
): Promise<Blob> {
  const parts: Blob[] = [];
  let bytes = 0;
  let count = 0;
  const writer = new ZipWriter(new WritableStream<Uint8Array>({
    write(chunk) {
      signal.throwIfAborted();
      bytes += chunk.length;
      if (bytes >= MAX_PREPARED_ZIP_BYTES) throw archiveSizeError();
      parts.push(new Blob([chunk]));
    }
  }), { useWebWorkers: false, level: 6, zip64: false, signal });
  await produce(async (name, data, entry) => {
    try {
      signal.throwIfAborted();
      if (++count >= 65_535 || utf8ByteLength(name) > 65_535) {
        throw new UploadPreparationError("This selection has too many entries or an entry name too long for browser ZIP preparation. Choose a smaller selection.");
      }
      if (data instanceof Blob && data.size >= MAX_PREPARED_ZIP_BYTES) {
        throw new UploadPreparationError(`“${name}” exceeds the browser preparation limit of 4 GiB per file. Choose a smaller file.`);
      }
      await writer.add(name, data instanceof Blob ? new BlobReader(data) : data, {
        ...(entry === undefined
          ? { directory: data === undefined, lastModDate: new Date(1980, 0, 1), extendedTimestamp: false }
          : { entry }),
        signal
      });
    } catch (cause) {
      // Failed admission can leave an input stream unclaimed by the ZIP writer.
      if (data instanceof ReadableStream && !data.locked) {
        // An already-failed stream may reject cancellation; retain the initiating failure.
        await Promise.allSettled([data.cancel(cause)]);
      }
      throw cause;
    }
  });
  signal.throwIfAborted();
  await writer.close(comment);
  return new Blob(parts, { type: "application/zip" });
}

function archiveSizeError(): UploadPreparationError {
  return new UploadPreparationError("The prepared ZIP exceeds the browser preparation limit of 4 GiB. Choose a smaller selection.");
}
