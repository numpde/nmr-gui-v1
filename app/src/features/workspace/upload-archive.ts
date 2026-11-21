import { uploadArchiveSource } from "./upload-archive-source";
import { UploadPreparationError } from "./upload-drop";

/** Prepare an Upload without submitting it or changing the original file. */
export async function archiveUpload(source: File | FileSystemDirectoryEntry, signal: AbortSignal): Promise<File> {
  signal.throwIfAborted();
  if (source instanceof File && /\.zip$/i.test(source.name)) {
    const { recompressUploadZip } = await import("./upload-zip-reader")
      .catch(cause => preparationLoadFailed(signal, cause));
    signal.throwIfAborted();
    return recompressUploadZip(source, signal);
  }
  const { writeUploadZip } = await import("./upload-zip-writer")
    .catch(cause => preparationLoadFailed(signal, cause));
  signal.throwIfAborted();
  const zip = await writeUploadZip(async (add) => {
    for await (const entry of uploadArchiveSource(source, signal)) await add(entry.name, entry.file);
  }, signal);
  return new File([zip], `${source.name}.zip`, { type: "application/zip" });
}

function preparationLoadFailed(signal: AbortSignal, cause: unknown): never {
  signal.throwIfAborted();
  // Browsers retain failed module loads for this page; selecting again cannot retry them.
  throw new UploadPreparationError("Upload preparation could not load. Reload this page, then select the file or folder again.", { cause });
}
