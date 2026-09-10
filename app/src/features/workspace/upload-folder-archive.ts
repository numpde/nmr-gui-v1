import { Zip, ZipPassThrough } from "fflate";
import { isWellFormedUnicode, utf8ByteLength } from "../../protocol/unicode";
import { UploadPreparationError } from "./upload-drop";

/** Package one folder without changing paths or loading whole source files into JS memory. */
export async function archiveUploadFolder(
  root: FileSystemDirectoryEntry,
  signal: AbortSignal
): Promise<File> {
  const parts: Blob[] = [];
  const names = new Set<string>();
  let archiveBytes = 22;
  const zip = new Zip((error, chunk) => {
    if (error) throw error;
    parts.push(new Blob([chunk]));
  });

  async function add(entry: FileSystemEntry, parent: string): Promise<void> {
    signal.throwIfAborted();
    if (!entry.name || entry.name === "." || entry.name === ".." ||
        /[\\/\0]/.test(entry.name) || !isWellFormedUnicode(entry.name)) {
      throw new UploadPreparationError("This folder contains a name that cannot be preserved safely in a ZIP file. Rename it and try again.");
    }
    const path = parent + entry.name;
    const name = entry.isDirectory ? `${path}/` : path;
    if (names.has(name)) {
      throw new UploadPreparationError("The folder contains duplicate archive paths. Drop the folder again.");
    }
    names.add(name);
    const file = entry.isDirectory ? null : await readFile(entry as FileSystemFileEntry);
    signal.throwIfAborted();
    const nameBytes = utf8ByteLength(name);
    // fflate writes classic ZIP: 16-bit entry counts/names and 32-bit offsets.
    archiveBytes += 92 + 2 * nameBytes + (file?.size ?? 0);
    if (names.size >= 65_535 || nameBytes > 65_535 || archiveBytes >= 0xffff_ffff) {
      throw new UploadPreparationError("This folder exceeds the browser ZIP format limits. Create a ZIP64 archive on your computer and choose that file instead.");
    }
    const member = new ZipPassThrough(name);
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
          throw new UploadPreparationError(`Could not read “${path}”. Drop the folder again.`, { cause });
        }
        signal.throwIfAborted();
        member.push(new Uint8Array(chunk));
      }
    }
    member.push(new Uint8Array(), true);
    if (entry.isDirectory) {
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
    throw new UploadPreparationError(`Could not read “${entry.name}”. Drop the folder again.`, { cause });
  }
}
