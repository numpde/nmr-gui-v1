import type { CardReference } from "../../ui/ReferencePopover";
import { REFERENCE_LABELS } from "../../ui/resource-presentation";
import type { UploadTransferState } from "./upload-transfer-state";

/** Upload lifecycle and download preparation captions shared by upload views. */
export const UPLOAD_LABELS = {
  preparingDownload: "Preparing download",
  recovery: "Upload recovery",
  finalized: "Finalized",
  notFinalized: "Not finalized",
} as const;

export function uploadTransferReference(state: UploadTransferState): CardReference | null {
  if (state.status !== "running" && state.status !== "recovery") return null;
  return state.step.kind === "reserve"
    ? { value: state.transfer.reservation.operationRef, label: REFERENCE_LABELS.operation }
    : { value: state.step.upload.uploadRef, label: REFERENCE_LABELS.upload };
}
