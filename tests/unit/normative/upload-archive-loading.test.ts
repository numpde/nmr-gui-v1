import { afterEach, expect, it, vi } from "vitest";

const writerPath = "../../../src/features/workspace/upload-zip-writer";
const readerPath = "../../../src/features/workspace/upload-zip-reader";

afterEach(() => {
  vi.doUnmock(writerPath);
  vi.doUnmock(readerPath);
  vi.resetModules();
});

it("loads ZIP code only when an uncancelled selection needs it", async () => {
  const loadWriter = vi.fn();
  const loadReader = vi.fn();
  const write = vi.fn(async () => new Blob(["prepared"]));
  vi.doMock(writerPath, () => { loadWriter(); return { writeUploadZip: write }; });
  vi.doMock(readerPath, () => { loadReader(); return { recompressUploadZip: vi.fn() }; });
  const { archiveUpload } = await import("../../../src/features/workspace/upload-archive");
  expect(loadWriter).not.toHaveBeenCalled();
  expect(loadReader).not.toHaveBeenCalled();
  const source = new File(["spectrum"], "spectrum.jdx");
  const cancelled = new AbortController();
  cancelled.abort();
  await expect(archiveUpload(source, cancelled.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(loadWriter).not.toHaveBeenCalled();
  expect(loadReader).not.toHaveBeenCalled();

  const result = await archiveUpload(source, new AbortController().signal);
  expect(result.name).toBe("spectrum.jdx.zip");
  expect(write).toHaveBeenCalledOnce();
  expect(loadWriter).toHaveBeenCalledOnce();
  expect(loadReader).not.toHaveBeenCalled();
});

it.each([
  ["spectrum.jdx", "loaded"], ["spectra.zip", "loaded"],
  ["spectrum.jdx", "failed"], ["spectra.zip", "failed"]
])("does not prepare %s after cancellation while code loading %s", async (name, outcome) => {
  let release!: (module: object) => void;
  let reject!: (cause: Error) => void;
  const pending = new Promise<object>((resolve, fail) => { release = resolve; reject = fail; });
  const loading = vi.fn(() => pending);
  const prepare = vi.fn();
  const path = name.endsWith(".zip") ? readerPath : writerPath;
  vi.doMock(path, loading);
  const { archiveUpload } = await import("../../../src/features/workspace/upload-archive");
  const controller = new AbortController();
  const result = archiveUpload(new File(["data"], name), controller.signal);
  try {
    await vi.waitFor(() => expect(loading).toHaveBeenCalledOnce());
    controller.abort();
  } finally {
    if (outcome === "failed") reject(new Error("Module unavailable"));
    else release({ writeUploadZip: prepare, recompressUploadZip: prepare });
  }
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(prepare).not.toHaveBeenCalled();
});

it.each(["spectrum.jdx", "spectra.zip"])("explains how to recover when preparation code for %s cannot load", async name => {
  const cause = new Error("Module unavailable");
  vi.doMock(name.endsWith(".zip") ? readerPath : writerPath, () => { throw cause; });
  const { archiveUpload } = await import("../../../src/features/workspace/upload-archive");
  const { UploadPreparationError } = await import("../../../src/features/workspace/upload-drop");
  const error = await archiveUpload(new File(["data"], name), new AbortController().signal).catch(failure => failure);
  expect(error).toBeInstanceOf(UploadPreparationError);
  expect(error.message).toBe("Upload preparation could not load. Reload this page, then select the file or folder again.");
  // Vitest wraps factory failures; the original failure must remain in the cause chain.
  let nested: unknown = error;
  while (nested instanceof Error && nested !== cause) nested = nested.cause;
  expect(nested).toBe(cause);
});
