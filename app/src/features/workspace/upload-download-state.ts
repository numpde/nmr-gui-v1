import type { UploadMetadata } from "../../api/upload-metadata";
import type { SelectedUploadTarget } from "./selected-upload-state";

export type UploadDownloadAttempt = Readonly<{ target: SelectedUploadTarget; upload: UploadMetadata }>;
export type UploadDownloadOutcome =
  | Readonly<{ status: "requested" }>
  | Readonly<{ status: "cancelled" }>
  | Readonly<{ status: "failed"; message: string }>;
export type UploadDownloadState = Readonly<{ status: "idle" }> |
  (Readonly<{ attempt: UploadDownloadAttempt }> & (Readonly<{ status: "preparing" }> | UploadDownloadOutcome));
export function uploadDownloadIsActive(state: UploadDownloadState): boolean {
  return state.status === "preparing";
}
