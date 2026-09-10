// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { archiveUploadFolder } from "../../../src/features/workspace/upload-folder-archive";
import { useUploadFileSelection } from "../../../src/features/workspace/use-upload-file-selection";

vi.mock("../../../src/features/workspace/upload-folder-archive", () => ({ archiveUploadFolder: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const directoryDrop = { items: [{ kind: "file", webkitGetAsEntry: () => ({ isDirectory: true }) }] } as unknown as DataTransfer;

it("keeps a replacement file when an earlier folder finishes preparing", async () => {
  let finish!: (file: File) => void;
  vi.mocked(archiveUploadFolder).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const { result } = renderHook(useUploadFileSelection);
  act(() => result.current.drop(directoryDrop));
  expect(result.current.selection.kind).toBe("preparing");
  const replacement = new File(["new"], "new.txt");
  act(() => result.current.chooseFile(replacement));
  expect(vi.mocked(archiveUploadFolder).mock.calls[0]![1].aborted).toBe(true);
  await act(async () => { finish(new File(["old"], "old.zip")); });
  expect(result.current.selection).toEqual({ kind: "selected", file: replacement });
});

it("aborts folder preparation when the owning form unmounts", () => {
  vi.mocked(archiveUploadFolder).mockImplementation(() => new Promise(() => {}));
  const { result, unmount } = renderHook(useUploadFileSelection);
  act(() => result.current.drop(directoryDrop));
  const signal = vi.mocked(archiveUploadFolder).mock.calls[0]![1];
  unmount();
  expect(signal.aborted).toBe(true);
});

it("clears the previous selection when a drop is rejected", () => {
  const { result } = renderHook(useUploadFileSelection);
  act(() => result.current.chooseFile(new File(["old"], "old.txt")));
  act(() => result.current.drop({ items: [] } as unknown as DataTransfer));
  expect(result.current.selection).toEqual({ kind: "failed", message: "Drop one file or one folder at a time." });
});
