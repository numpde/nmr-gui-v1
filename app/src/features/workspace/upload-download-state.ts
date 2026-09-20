import type { UploadMetadata } from "../../api/upload-metadata";
import type { SelectedUploadTarget } from "./selected-upload-state";

export type UploadDownloadAttempt = Readonly<{ target: SelectedUploadTarget; upload: UploadMetadata }>;
export type UploadDownloadState = Readonly<{ status: "idle" }> | Readonly<{
  status: "choosing" | "authorizing" | "downloading" | "stopping" | "saved" | "failed" | "cancelled";
  attempt: UploadDownloadAttempt; received: number; message?: string;
}>;
export function uploadDownloadIsActive(state: UploadDownloadState): boolean {
  return state.status === "choosing" || state.status === "authorizing" || state.status === "downloading" || state.status === "stopping";
}
