/** Carries the exact Project Upload target and whether a handed-off deletion remains unconfirmed. */
import type { UploadMetadata } from "../../api/upload-metadata";
import type { ProjectRequestScope } from "./project-request-scope";

export type UploadDeletionTarget = Readonly<{ scope: ProjectRequestScope; upload: UploadMetadata }>;
export type UploadDeletionAttempt = Readonly<{
  status: "preparing" | "running"; target: UploadDeletionTarget; resume: "initial" | "unconfirmed";
}>;
export type UploadDeletionRecovery = Readonly<{
  status: "unconfirmed"; target: UploadDeletionTarget; message: string; retry?: "blocked";
}>;
export type UploadDeletionCommitted = Readonly<{ status: "committed"; target: UploadDeletionTarget }>;
export type UploadDeletionState = Readonly<{ status: "idle" }> | UploadDeletionAttempt | UploadDeletionRecovery | UploadDeletionCommitted;

export function uploadDeletionMatchesScope(target: UploadDeletionTarget, scope: ProjectRequestScope): boolean {
  return target.scope.apiOrigin === scope.apiOrigin && target.scope.principalRef === scope.principalRef &&
    target.scope.projectRef === scope.projectRef;
}
export function uploadDeletionTargets(state: UploadDeletionState,
  target: Readonly<{ scope: ProjectRequestScope; uploadRef: UploadMetadata["uploadRef"] }>): boolean {
  return state.status !== "idle" && state.target.upload.uploadRef === target.uploadRef &&
    uploadDeletionMatchesScope(state.target, target.scope);
}
export function uploadDeletionIsActive(state: UploadDeletionState): state is UploadDeletionAttempt | UploadDeletionCommitted {
  return state.status === "preparing" || state.status === "running" || state.status === "committed";
}
export function uploadDeletionHasRecovery(state: UploadDeletionState): boolean {
  return state.status === "unconfirmed" || state.status === "running" ||
    (state.status === "preparing" && state.resume === "unconfirmed");
}
