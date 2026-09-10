import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { isWellFormedUnicode, utf8ByteLength } from "../../protocol/unicode";
import { UploadPreparationError } from "./upload-drop";

/** Package a file or folder without changing paths or loading whole source files into JS memory. */
export async function archiveUpload(
  root: FileSystemDirectoryEntry | File,
  signal: AbortSignal
): Promise<File> {
  const parts: Blob[] = [];
  const names = new Set<string>();
  let archiveBytes = 0;
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    archiveBytes += chunk.length;
    if (archiveBytes >= 0xffff_ffff) throw zipFormatLimit();
    parts.push(new Blob([chunk]));
  });

  async function add(entry: FileSystemEntry | File, parent: string): Promise<void> {
    signal.throwIfAborted();
    if (!entry.name || entry.name === "." || entry.name === ".." ||
        /[\\/\0]/.test(entry.name) || !isWellFormedUnicode(entry.name)) {
      throw new UploadPreparationError("This selection contains a name that cannot be preserved safely in a ZIP file. Rename it and try again.");
    }
    const directory = !(entry instanceof File) && entry.isDirectory;
    const path = parent + entry.name;
    const name = directory ? `${path}/` : path;
    if (names.has(name)) {
      throw new UploadPreparationError("The selection contains duplicate archive paths. Select the file or folder again.");
    }
    names.add(name);
    const file = entry instanceof File ? entry : directory ? null : await readFile(entry as FileSystemFileEntry);
    signal.throwIfAborted();
    const nameBytes = utf8ByteLength(name);
    // Classic ZIP limits both original member sizes and actual compressed output.
    if (names.size >= 65_535 || nameBytes > 65_535 || (file?.size ?? 0) >= 0xffff_ffff) {
      throw zipFormatLimit();
    }
    const member = file === null ? new ZipPassThrough(name) : new ZipDeflate(name, { level: 6 });
    // Stable archive metadata makes repeated drops of unchanged content identical.
    member.mtime = new Date(1980, 0, 1);
    zip.add(member);
    if (file !== null) {
      for (let offset = 0; offset < file.size; offset += 128 * 1024) {
        signal.throwIfAborted();
        let chunk: ArrayBuffer;
        try {
          chunk = await file.slice(offset, offset + 128 * 1024).arrayBuffer();
        } catch (cause) {
          throw new UploadPreparationError(`Could not read “${path}”. Select the file or folder again.`, { cause });
        }
        signal.throwIfAborted();
        member.push(new Uint8Array(chunk));
        // Give cancellation and rendering a task between bounded compression chunks.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        signal.throwIfAborted();
      }
    }
    member.push(new Uint8Array(), true);
    if (directory) {
      const children = await readDirectory(entry as FileSystemDirectoryEntry, signal);
      children.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      for (const child of children) await add(child, `${path}/`);
    }
  }

  try {
    await add(root, "");
    signal.throwIfAborted();
    zip.end();
    return new File(parts, `${root.name}.zip`, { type: "application/zip" });
  } finally {
    zip.terminate();
  }
}

async function readDirectory(
  directory: FileSystemDirectoryEntry,
  signal: AbortSignal
): Promise<FileSystemEntry[]> {
  const reader = directory.createReader();
  const entries: FileSystemEntry[] = [];
  for (;;) {
    signal.throwIfAborted();
    let batch: FileSystemEntry[];
    try {
      batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
        reader.readEntries(resolve, reject);
      });
    } catch (cause) {
      throw new UploadPreparationError(`Could not read folder “${directory.name}”. Drop it again.`, { cause });
    }
    signal.throwIfAborted();
    if (batch.length === 0) return entries;
    entries.push(...batch);
  }
}

async function readFile(entry: FileSystemFileEntry): Promise<File> {
  try {
    return await new Promise<File>((resolve, reject) => entry.file(resolve, reject));
  } catch (cause) {
    throw new UploadPreparationError(`Could not read “${entry.name}”. Select the file or folder again.`, { cause });
  }
}

function zipFormatLimit(): UploadPreparationError {
  return new UploadPreparationError("This selection exceeds the browser ZIP format limits. Create a ZIP64 archive on your computer and choose that file instead.");
}
