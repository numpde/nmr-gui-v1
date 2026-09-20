import { type UploadDownloadAttempt, type UploadDownloadState, uploadDownloadIsActive } from "./upload-download-state";
/** Tracks one local download; grants, file handles and bytes stay outside published state. */
import type { UploadMetadata } from "../../api/upload-metadata";
import { createPublishedStateController } from "../../ui/published-state-controller";
import type { SelectedUploadTarget } from "./selected-upload-state";
import type { UploadByteDownloadResult } from "../../api/upload-byte-download";

export function createUploadDownloadController() {
  const state = createPublishedStateController<UploadDownloadState>({ status: "idle" });
  const owns = (attempt: UploadDownloadAttempt) => {
    const current = state.read();
    return current.status !== "idle" && current.attempt === attempt && uploadDownloadIsActive(current);
  };
  return {
    read: state.read, subscribe: state.subscribe, owns,
    begin: (target: SelectedUploadTarget, upload: UploadMetadata): UploadDownloadAttempt | undefined => {
      if (uploadDownloadIsActive(state.read())) return undefined;
      const attempt = { target, upload };
      state.publish({ status: "choosing", attempt, received: 0 });
      return attempt;
    },
    advance: (attempt: UploadDownloadAttempt, status: "authorizing" | "downloading", received = 0) => {
      if (owns(attempt) && state.read().status !== "stopping") state.publish({ status, attempt, received });
    },
    settle: (attempt: UploadDownloadAttempt, result: UploadByteDownloadResult) => {
      if (owns(attempt)) state.publish({ ...result, attempt, received: result.status === "saved" ? attempt.upload.byteLength : 0 });
    },
    interrupt: () => {
      const current = state.read();
      // File opening, writing and closing must settle before another download can own the slot.
      if (current.status === "downloading") { state.publish({ ...current, status: "stopping" }); return; }
      if (current.status === "stopping") return;
      if (current.status !== "idle" && uploadDownloadIsActive(current)) state.publish({ ...current, status: "cancelled",
        message: "Download stopped. Check the chosen file before using it." });
    },
    dismiss: () => { if (!uploadDownloadIsActive(state.read())) state.publish({ status: "idle" }); }
  };
}
export type UploadDownloadController = ReturnType<typeof createUploadDownloadController>;
