// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { archiveUpload } from "../../../src/features/workspace/upload-archive";
import { useUploadFileSelection } from "../../../src/features/workspace/use-upload-file-selection";

vi.mock("../../../src/features/workspace/upload-archive", () => ({ archiveUpload: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const directoryDrop = { items: [{ kind: "file", webkitGetAsEntry: () => ({ isDirectory: true }) }] } as unknown as DataTransfer;

it("keeps a replacement file when an earlier folder finishes preparing", async () => {
  let finish!: (file: File) => void;
  vi.mocked(archiveUpload).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const { result } = renderHook(() => useUploadFileSelection(vi.fn()));
  act(() => result.current.drop(directoryDrop));
  expect(result.current.selection.kind).toBe("preparing");
  const replacement = new File([], "new.zip");
  act(() => result.current.chooseFile(replacement));
  expect(vi.mocked(archiveUpload).mock.calls[0]![1].aborted).toBe(true);
  await act(async () => { finish(new File([], "old.zip")); });
  expect(result.current.selection).toEqual({ kind: "selected", file: replacement });
});

it("aborts folder preparation when the owning form unmounts", () => {
  vi.mocked(archiveUpload).mockImplementation(() => new Promise(() => {}));
  const { result, unmount } = renderHook(() => useUploadFileSelection(vi.fn()));
  act(() => result.current.drop(directoryDrop));
  const signal = vi.mocked(archiveUpload).mock.calls[0]![1];
  unmount();
  expect(signal.aborted).toBe(true);
});

it("clears the previous selection when a drop is rejected", () => {
  const { result } = renderHook(() => useUploadFileSelection(vi.fn()));
  act(() => result.current.chooseFile(new File([], "old.zip")));
  act(() => result.current.drop({ items: [] } as unknown as DataTransfer));
  expect(result.current.selection).toEqual({ kind: "selected", file: null });
});

it("compresses single files from the chooser and drops through the same preparation path", async () => {
  const source = new File(["##TITLE=Example"], "spectrum.jdx");
  const packed = new File(["zip bytes"], "spectrum.jdx.zip");
  vi.mocked(archiveUpload).mockResolvedValue(packed);
  const { result } = renderHook(() => useUploadFileSelection(vi.fn()));
  await act(async () => result.current.chooseFile(source));
  expect(result.current.selection).toEqual({ kind: "selected", file: packed });
  await act(async () => result.current.drop({ items: [{ kind: "file", getAsFile: () => source }] } as unknown as DataTransfer));
  expect(result.current.selection).toEqual({ kind: "selected", file: packed });
  expect(vi.mocked(archiveUpload).mock.calls.map(call => call[0])).toEqual([source, source]);
});

it("verifies an existing ZIP before selecting the prepared result", async () => {
  const original = new File(["archive"], "data.ZIP");
  vi.mocked(archiveUpload).mockResolvedValue(original);
  const { result } = renderHook(() => useUploadFileSelection(vi.fn()));
  await act(async () => result.current.chooseFile(original));
  expect(result.current.selection).toEqual({ kind: "selected", file: original });
  expect(archiveUpload).toHaveBeenCalledWith(original, expect.any(AbortSignal));
});

it("releases the native selection so the same file can be selected after preparation fails", async () => {
  vi.mocked(archiveUpload).mockRejectedValue(new Error("unreadable"));
  const { result } = renderHook(() => useUploadFileSelection(vi.fn()));
  const input = document.createElement("input");
  input.type = "file";
  // jsdom cannot populate a native file path, so supply the already-selected value.
  Object.defineProperty(input, "value", { writable: true, value: "C:\\fakepath\\spectrum.jdx" });
  Object.defineProperty(result.current.inputRef, "current", { value: input });
  await act(async () => result.current.chooseFile(new File(["data"], "spectrum.jdx")));
  expect(result.current.selection).toEqual({ kind: "selected", file: null });
  expect(input.value).toBe("");
});

it("reports a preparation failure once but ignores a superseded rejection", async () => {
  const reportIssue = vi.fn();
  let reject!: (error: Error) => void;
  vi.mocked(archiveUpload).mockImplementation(() => new Promise((_resolve, fail) => { reject = fail; }));
  const { result, rerender } = renderHook(() => useUploadFileSelection(reportIssue));
  act(() => result.current.chooseFile(new File(["data"], "first.txt")));
  act(() => result.current.chooseFile(null));
  await act(async () => reject(new Error("obsolete")));
  expect(reportIssue).not.toHaveBeenCalled();
  act(() => result.current.chooseFile(new File(["data"], "second.txt")));
  await act(async () => reject(new Error("unreadable")));
  rerender();
  expect(reportIssue).toHaveBeenCalledExactlyOnceWith("Could not prepare the upload. Select the file or folder again.");
});
