import { uploadArchiveSource } from "./upload-archive-source";
import { writeUploadZip } from "./upload-zip-writer";
import { recompressUploadZip } from "./upload-zip-reader";

/** Prepare an Upload without submitting it or changing the original file. */
export async function archiveUpload(source: File | FileSystemDirectoryEntry, signal: AbortSignal): Promise<File> {
  if (source instanceof File && /\.zip$/i.test(source.name)) return recompressUploadZip(source, signal);
  const zip = await writeUploadZip(async (add) => {
    for await (const entry of uploadArchiveSource(source, signal)) await add(entry.name, entry.file);
  }, signal);
  return new File([zip], `${source.name}.zip`, { type: "application/zip" });
}
