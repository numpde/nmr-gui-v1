import type { UploadMetadata } from "../../api/upload-metadata";
import type { SelectedUploadTarget } from "./selected-upload-state";

type Edit = Readonly<{ target: SelectedUploadTarget; base: UploadMetadata; description: string; message?: string | undefined }>;
export type UploadDescriptionState = Readonly<{ status: "idle" }> | (Edit & Readonly<{
  status: "editing" | "preparing" | "running" | "unconfirmed";
}>);
export type UploadDescriptionEdit = Exclude<UploadDescriptionState, { status: "idle" }>;
export function uploadDescriptionIsActive(state: UploadDescriptionState): boolean {
  return state.status === "preparing" || state.status === "running";
}
export function uploadDescriptionHasRecovery(state: UploadDescriptionState): boolean {
  return state.status === "running" || state.status === "unconfirmed";
}
