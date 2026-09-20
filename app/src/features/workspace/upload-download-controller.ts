import { type UploadDownloadAttempt, type UploadDownloadState, type UploadDownloadOutcome, uploadDownloadIsActive } from "./upload-download-state";
/** Tracks one local download; grants, file handles and bytes stay outside published state. */
import type { UploadMetadata } from "../../api/upload-metadata";
import { createPublishedStateController } from "../../ui/published-state-controller";
import type { SelectedUploadTarget } from "./selected-upload-state";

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
      state.publish({ status: "preparing", attempt });
      return attempt;
    },
    settle: (attempt: UploadDownloadAttempt, result: UploadDownloadOutcome) => {
      if (owns(attempt)) state.publish({ ...result, attempt });
    },
    interrupt: () => {
      const current = state.read();
      if (current.status === "preparing") state.publish({ status: "cancelled", attempt: current.attempt });
    },
    dismiss: () => { if (!uploadDownloadIsActive(state.read())) state.publish({ status: "idle" }); }
  };
}
export type UploadDownloadController = ReturnType<typeof createUploadDownloadController>;
