export type UploadDrop =
  | Readonly<{ kind: "file"; file: File }>
  | Readonly<{ kind: "folder"; entry: FileSystemDirectoryEntry }>;

export class UploadPreparationError extends Error {}

/** Capture native handles while the drop event still permits reading its data. */
export function captureUploadDrop(transfer: DataTransfer): UploadDrop {
  const items = Array.from(transfer.items).filter((item) => item.kind === "file");
  if (items.length !== 1) {
    throw new UploadPreparationError("Drop one file or one folder at a time.");
  }
  const item = items[0]!;
  const entry = item.webkitGetAsEntry?.();
  if (entry?.isDirectory) {
    return { kind: "folder", entry: entry as FileSystemDirectoryEntry };
  }
  const file = item.getAsFile();
  if (file === null) {
    throw new UploadPreparationError("Could not read the dropped item. Choose the file again.");
  }
  return { kind: "file", file };
}
