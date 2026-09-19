import { sameUploadResource, sameUploadTarget, type SelectedUploadTarget } from "./selected-upload-state";
import { uploadDescriptionIsActive, type UploadDescriptionState } from "./upload-description-state";
import { uploadDownloadIsActive, type UploadDownloadState } from "./upload-download-state";
import { uploadTransferHasLocalRecovery, type UploadTransferState } from "./upload-transfer-state";

export function uploadDescriptionBlocksRead(state: UploadDescriptionState, target: SelectedUploadTarget): boolean {
  return state.status !== "idle" && uploadDescriptionIsActive(state) && sameUploadTarget(state.target, target);
}

/** The same operation conflicts govern initial deletion and recovery retry. */
export function uploadDeletionIsBlocked(target: SelectedUploadTarget, state: Readonly<{
  description: UploadDescriptionState;
  download: UploadDownloadState;
  transfer: UploadTransferState;
  selectionEditing: boolean;
}>): boolean {
  return state.selectionEditing || uploadTransferHasLocalRecovery(state.transfer) ||
    (state.download.status !== "idle" && uploadDownloadIsActive(state.download) &&
      sameUploadResource(state.download.attempt.target, target)) ||
    (state.description.status !== "idle" &&
      (uploadDescriptionIsActive(state.description) || state.description.status === "unconfirmed") &&
      sameUploadResource(state.description.target, target));
}
