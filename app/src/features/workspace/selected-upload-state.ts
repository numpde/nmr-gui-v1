import type { UploadMetadata, UploadRef } from "../../api/upload-metadata";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";

export type SelectedUploadTarget = Readonly<{ scope: ProjectRequestScope; uploadRef: UploadRef }>;
type Observation = Readonly<{ target: SelectedUploadTarget; upload?: UploadMetadata }>;
export type SelectedUploadState =
  | Readonly<{ status: "idle" }>
  | (Observation & Readonly<{ status: "running" }>)
  | Readonly<{ status: "success"; target: SelectedUploadTarget; upload: UploadMetadata }>
  | (Observation & Readonly<{ status: "error"; message: string }>);
export type UploadReadAttempt = Extract<SelectedUploadState, { status: "running" }>;

export function sameUploadTarget(left: SelectedUploadTarget, right: SelectedUploadTarget): boolean {
  return left.uploadRef === right.uploadRef && sameProjectRequestScope(left.scope, right.scope);
}

/** Recovery follows the same resource across replacement credentials for the same user. */
export function sameUploadResource(left: SelectedUploadTarget, right: SelectedUploadTarget): boolean {
  return left.uploadRef === right.uploadRef && left.scope.apiOrigin === right.scope.apiOrigin &&
    left.scope.principalRef === right.scope.principalRef && left.scope.projectRef === right.scope.projectRef;
}
