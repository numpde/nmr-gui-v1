import type { UploadDownloadFileChoice } from "./upload-download-file-choice";

type SaveFilePicker = (options: { suggestedName: string }) => Promise<{
  createWritable: () => Promise<WritableStream<Uint8Array>>;
}>;

/** The picker is called synchronously from the click; handles never enter workspace snapshots. */
export function chooseUploadDownloadFile(suggestedName: string): Promise<UploadDownloadFileChoice> {
  const picker = (window as Window & { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker;
  if (picker === undefined) return Promise.resolve({ status: "unavailable", message:
    "This browser cannot stream downloads to a file. Use a browser that supports the file save picker, such as desktop Chrome or Edge."
  });
  return picker.call(window, { suggestedName }).then(handle => ({ status: "chosen", destination: { open: () => handle.createWritable() } }), error => {
    if (error instanceof DOMException && error.name === "AbortError") return { status: "cancelled" };
    return { status: "unavailable", message: "The file save picker could not open. Allow file access and try Download file again." };
  });
}
