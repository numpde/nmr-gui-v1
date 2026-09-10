import { BlobReader, ERR_INVALID_CRC32, Reader, ZipReader, type Entry, type FileEntry } from "@zip.js/zip.js";
import { UploadPreparationError } from "./upload-drop";
import { writeUploadZip, type AddUploadZipEntry } from "./upload-zip-writer";

// This is a browser preparation budget, not an API or ZIP-format limit.
export const MAX_EXPANDED_UPLOAD_ZIP_BYTES = 4 * 1024 * 1024 * 1024;

/** Validate original entry CRCs while recompressing; a failed or incomplete candidate is never selected. */
export async function recompressUploadZip(
  file: File, signal: AbortSignal, maxExpandedBytes = MAX_EXPANDED_UPLOAD_ZIP_BYTES
): Promise<File> {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal.reason);
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  const reader = new ZipReader(new CompleteBlobReader(file, controller.signal), {
    checkCrc32: true, strictness: "strict", checkOverlappingEntry: true, useWebWorkers: false
  });
  let active: Promise<unknown>[] = [];
  let expandedBytes = 0;
  let preserveOriginal = false;
  try {
    controller.signal.throwIfAborted();
    const entries = await reader.getEntries();
    if (reader.digitalSignature?.length) {
      throw new UploadPreparationError("This ZIP is digitally signed. Choose an unsigned ZIP created from the original files.");
    }
    const candidate = await writeUploadZip(async (add: AddUploadZipEntry) => {
      for (const entry of entries) {
        controller.signal.throwIfAborted();
        if (entry.encrypted) throw new UploadPreparationError(`“${entry.filename}” is encrypted. Choose a decrypted ZIP.`);
        if (entry.directory) {
          if (entry.uncompressedSize !== 0) {
            throw new UploadPreparationError(`The ZIP directory “${entry.filename}” contains file data. Recreate the ZIP from the original files.`);
          }
          await readZipEntry(entry, new WritableStream({
            write(chunk: Uint8Array) {
              if (chunk.length !== 0) throw new UploadPreparationError(`The ZIP directory “${entry.filename}” contains file data.`);
            }
          }), controller.signal);
          preserveOriginal ||= hasExtraMetadata(entry);
          await add(entry.filename, undefined, entry);
          continue;
        }
        const bridge = new TransformStream<Uint8Array, Uint8Array>({ transform(chunk, output) {
          controller.signal.throwIfAborted();
          expandedBytes += chunk.length;
          if (expandedBytes > maxExpandedBytes) {
            const failure = new UploadPreparationError(`This ZIP expands beyond the browser preparation budget of ${maxExpandedBytes.toLocaleString("en-US")} bytes. Choose a smaller ZIP.`);
            controller.abort(failure);
            throw failure;
          }
          output.enqueue(chunk);
        } });
        active = [
          readZipEntry(entry, bridge.writable, controller.signal),
          add(entry.filename, bridge.readable, entry)
        ];
        await Promise.all(active);
        active = [];
        // Extra fields can contain data that zip.js only partially interprets.
        preserveOriginal ||= hasExtraMetadata(entry);
      }
    }, controller.signal, reader.comment);
    if (preserveOriginal || candidate.size >= file.size) return file;
    return new File([candidate], file.name, { type: "application/zip", lastModified: file.lastModified });
  } catch (cause) {
    const failure = controller.signal.aborted ? controller.signal.reason : cause;
    controller.abort(failure);
    await Promise.allSettled(active);
    if (signal.aborted || failure instanceof UploadPreparationError) throw failure;
    throw new UploadPreparationError("Could not prepare this ZIP. Select it again.", { cause });
  } finally {
    await reader.close();
    signal.removeEventListener("abort", cancel);
  }
}

function hasExtraMetadata(entry: Entry): boolean {
  // Rebuilding even equal local/central fields can lose precision or opaque payloads.
  return Boolean(entry.rawExtraField?.length || entry.localDirectory?.rawExtraField?.length);
}

/** Route metadata and streamed payload reads through the same cancellation and I/O boundary. */
class CompleteBlobReader extends Reader<Blob> {
  private readonly source: BlobReader;

  constructor(file: Blob, private readonly signal: AbortSignal) {
    super(file);
    this.source = new BlobReader(file);
    this.size = file.size;
  }

  override async readUint8Array(offset: number, length: number): Promise<Uint8Array> {
    this.signal.throwIfAborted();
    let bytes: Uint8Array;
    try {
      bytes = await this.source.readUint8Array(offset, length);
    } catch (cause) {
      this.signal.throwIfAborted();
      throw new UploadPreparationError("Could not read the selected ZIP file. Select it again.", { cause });
    }
    this.signal.throwIfAborted();
    if (bytes.length !== length) {
      throw new UploadPreparationError("This ZIP is incomplete. Obtain a complete copy and select it again.");
    }
    return bytes;
  }
}

async function readZipEntry(entry: Entry, output: WritableStream<Uint8Array>, signal: AbortSignal): Promise<unknown> {
  try {
    // zip.js 2.14 exposes getData on directories too; its Entry union omits that method.
    return await (entry as Entry & Pick<FileEntry, "getData">).getData(output, { signal });
  } catch (cause) {
    if (cause instanceof Error && cause.message === ERR_INVALID_CRC32) {
      throw new UploadPreparationError(`“${entry.filename}” failed its ZIP checksum check. Recreate the ZIP from an intact source copy.`, { cause });
    }
    throw cause;
  }
}
