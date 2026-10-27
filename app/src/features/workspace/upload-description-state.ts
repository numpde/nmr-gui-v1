import type { UploadMetadata } from "../../api/upload-metadata";
import type { SelectedUploadTarget } from "./selected-upload-state";

type Attempt = Readonly<{ target: SelectedUploadTarget; base: UploadMetadata; description: string }>;
export type UploadDescriptionState =
  | Readonly<{ status: "idle" }>
  | (Attempt & Readonly<{ status: "preparing" | "running" }>)
  | (Attempt & Readonly<{ status: "unconfirmed" | "observed" | "rejected"; message: string }>);
export type UploadDescriptionAttempt = Exclude<UploadDescriptionState, { status: "idle" }>;
export function uploadDescriptionIsActive(state: UploadDescriptionState): boolean {
  return state.status === "preparing" || state.status === "running";
}
export function uploadDescriptionHasRecovery(state: UploadDescriptionState): boolean {
  return state.status === "running" || state.status === "unconfirmed";
}
