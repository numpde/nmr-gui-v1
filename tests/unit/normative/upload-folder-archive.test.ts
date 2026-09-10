import { expect, it } from "vitest";
import { unzipSync } from "fflate";
import { archiveUploadFolder } from "../../../src/features/workspace/upload-folder-archive";
import { captureUploadDrop } from "../../../src/features/workspace/upload-drop";

function file(name: string, contents: string): FileSystemFileEntry {
  return { name, isDirectory: false, file: (accept: FileCallback) => accept(new File([contents], name)) } as FileSystemFileEntry;
}
function folder(name: string, children: FileSystemEntry[]): FileSystemDirectoryEntry {
  return { name, isDirectory: true, createReader: () => {
    let offset = 0;
    return { readEntries: (accept: FileSystemEntriesCallback) => {
      accept(children.slice(offset, offset + 100)); offset += 100;
    } };
  } } as FileSystemDirectoryEntry;
}

it("preserves folder paths, empty directories, Unicode, duplicate basenames and every directory batch", async () => {
  const root = folder("Spectra", [folder("empty", []), folder("α", [file("data", "nested")]),
    ...Array.from({ length: 105 }, (_, i) => file(`data${i}`, String(i))), file("data", "root")]);
  const result = await archiveUploadFolder(root, new AbortController().signal);
  expect(result.name).toBe("Spectra.zip");
  const entries = unzipSync(new Uint8Array(await result.arrayBuffer()));
  expect(Object.keys(entries)).toHaveLength(110);
  expect(entries["Spectra/empty/"]).toEqual(new Uint8Array());
  expect(new TextDecoder().decode(entries["Spectra/α/data"])).toBe("nested");
  expect(new TextDecoder().decode(entries["Spectra/data"])).toBe("root");
  for (let i = 0; i < 105; i++) expect(new TextDecoder().decode(entries[`Spectra/data${i}`])).toBe(String(i));
  const repeated = await archiveUploadFolder(root, new AbortController().signal);
  expect(await repeated.arrayBuffer()).toEqual(await result.arrayBuffer());
});

it("fails the whole preparation when a nested file cannot be read", async () => {
  const unreadable = { name: "lost", isDirectory: false,
    file: (_accept: FileCallback, reject: ErrorCallback) => reject(new DOMException("gone")) } as FileSystemFileEntry;
  await expect(archiveUploadFolder(folder("root", [file("ok", "ok"), unreadable]), new AbortController().signal))
    .rejects.toThrow("Could not read “lost”");
});

it("stops after an outstanding directory read is cancelled", async () => {
  let accept!: FileSystemEntriesCallback;
  const root = { name: "root", isDirectory: true, createReader: () => ({
    readEntries: (callback: FileSystemEntriesCallback) => { accept = callback; }
  }) } as FileSystemDirectoryEntry;
  const controller = new AbortController();
  const pending = archiveUploadFolder(root, controller.signal);
  controller.abort();
  accept([file("late", "late")]);
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
});

it("rejects multiple dropped roots instead of silently omitting files", () => {
  expect(() => captureUploadDrop({ items: [{ kind: "file" }, { kind: "file" }] } as unknown as DataTransfer))
    .toThrow("Drop one file or one folder at a time");
});

it("captures an ordinary dropped file without packaging it", () => {
  const selected = new File(["bytes"], "data");
  expect(captureUploadDrop({ items: [{ kind: "file", getAsFile: () => selected }] } as unknown as DataTransfer))
    .toEqual({ kind: "file", file: selected });
});

it("rejects ZIP64-sized source metadata before reading file bytes", async () => {
  const huge = { name: "huge", isDirectory: false,
    file: (accept: FileCallback) => accept({ size: 0xffff_ffff } as File) } as FileSystemFileEntry;
  await expect(archiveUploadFolder(folder("root", [huge]), new AbortController().signal))
    .rejects.toThrow("Create a ZIP64 archive");
});
