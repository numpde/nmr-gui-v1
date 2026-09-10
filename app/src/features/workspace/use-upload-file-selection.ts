import { useEffect, useRef, useState } from "react";
import { archiveUpload } from "./upload-archive";
import { captureUploadDrop, UploadPreparationError } from "./upload-drop";

type UploadFileSelection =
  | Readonly<{ kind: "selected"; file: File | null }>
  | Readonly<{ kind: "preparing" }>
  | Readonly<{ kind: "failed"; message: string }>;

/** The form lifetime owns preparation; replacement and unmount invalidate its result. */
export function useUploadFileSelection() {
  const [selection, setSelection] = useState<UploadFileSelection>({ kind: "selected", file: null });
  const preparation = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => preparation.current?.abort(), []);

  function abortPreparation(): void {
    preparation.current?.abort();
    preparation.current = null;
  }

  function setInputFile(file: File): void {
    if (inputRef.current === null) return;
    const files = new DataTransfer();
    files.items.add(file);
    inputRef.current.files = files.files;
  }

  function fail(error: unknown): void {
    setSelection({ kind: "failed", message: error instanceof UploadPreparationError
      ? error.message : "Could not prepare the upload. Select the file or folder again." });
  }

  function prepare(source: File | FileSystemDirectoryEntry): void {
    // Release the native selection so choosing the same source can retry a failure.
    if (inputRef.current !== null) inputRef.current.value = "";
    const controller = new AbortController();
    preparation.current = controller;
    setSelection({ kind: "preparing" });
    void archiveUpload(source, controller.signal).then((file) => {
      if (!controller.signal.aborted) {
        setInputFile(file);
        abortPreparation();
        setSelection({ kind: "selected", file });
      }
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) fail(error);
    });
  }

  function chooseFile(file: File | null): void {
    abortPreparation();
    // Existing archives retain their bytes; empty files keep the form's validation.
    if (file === null || file.size === 0 || /\.zip$/i.test(file.name)) {
      setSelection({ kind: "selected", file });
    } else {
      prepare(file);
    }
  }

  function drop(transfer: DataTransfer): void {
    abortPreparation();
    if (inputRef.current !== null) inputRef.current.value = "";
    try {
      const dropped = captureUploadDrop(transfer);
      if (dropped.kind === "file") {
        setInputFile(dropped.file);
        chooseFile(dropped.file);
      } else {
        prepare(dropped.entry);
      }
    } catch (error) {
      fail(error);
    }
  }

  return { selection, inputRef, chooseFile, drop };
}
