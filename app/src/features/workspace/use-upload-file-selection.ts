import { useEffect, useRef, useState } from "react";
import { archiveUploadFolder } from "./upload-folder-archive";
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

  function chooseFile(file: File | null): void {
    preparation.current?.abort();
    preparation.current = null;
    setSelection({ kind: "selected", file });
  }

  function fail(error: unknown): void {
    setSelection({ kind: "failed", message: error instanceof UploadPreparationError
      ? error.message : "Could not prepare the dropped item. Drop it again." });
  }

  function drop(transfer: DataTransfer): void {
    preparation.current?.abort();
    preparation.current = null;
    if (inputRef.current !== null) inputRef.current.value = "";
    try {
      const dropped = captureUploadDrop(transfer);
      if (dropped.kind === "file") {
        acceptDroppedFile(dropped.file);
        return;
      }
      const controller = new AbortController();
      preparation.current = controller;
      setSelection({ kind: "preparing" });
      void archiveUploadFolder(dropped.entry, controller.signal).then((file) => {
        if (!controller.signal.aborted) acceptDroppedFile(file);
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) fail(error);
      });
    } catch (error) {
      fail(error);
    }
  }

  function acceptDroppedFile(file: File): void {
    // Reflect the selected archive in the native control as well as the visible label.
    if (inputRef.current !== null) {
      const transfer = new DataTransfer();
      transfer.items.add(file);
      inputRef.current.files = transfer.files;
    }
    chooseFile(file);
  }

  return { selection, inputRef, chooseFile, drop };
}
