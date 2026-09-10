import { isWellFormedUnicode } from "../../protocol/unicode";
import { UploadPreparationError } from "./upload-drop";

export type UploadArchiveSourceEntry = Readonly<{ name: string; file?: File }>;

/** Enumerate native sources completely, preserving the root folder and empty directories. */
export async function* uploadArchiveSource(
  source: File | FileSystemDirectoryEntry,
  signal: AbortSignal,
  parent = ""
): AsyncGenerator<UploadArchiveSourceEntry> {
  signal.throwIfAborted();
  if (!source.name || source.name === "." || source.name === ".." ||
      /[\\/\0]/.test(source.name) || !isWellFormedUnicode(source.name)) {
    throw new UploadPreparationError("This selection contains a name that cannot be preserved safely in a ZIP file. Rename it and try again.");
  }
  const path = parent + source.name;
  if (source instanceof File) {
    yield { name: path, file: source };
    return;
  }
  yield { name: `${path}/` };
  const children = await readDirectory(source, signal);
  children.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  for (const child of children) {
    const entry = child.isDirectory ? child as FileSystemDirectoryEntry : await readFile(child as FileSystemFileEntry);
    yield* uploadArchiveSource(entry, signal, `${path}/`);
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
