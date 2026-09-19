/** Owns one selected Upload observation independently of Job selection and list pagination. */
import type { UploadMetadata, UploadRef } from "../../api/upload-metadata";
import { createPublishedStateController } from "../../ui/published-state-controller";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import type { DiscoveryAttemptFailure } from "./discovery-failure";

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

export function createSelectedUploadController() {
  const state = createPublishedStateController<SelectedUploadState>({ status: "idle" });
  function owns(attempt: UploadReadAttempt, scope: ProjectRequestScope | undefined): boolean {
    return state.read() === attempt && scope !== undefined && sameProjectRequestScope(attempt.target.scope, scope);
  }
  return {
    read: state.read, subscribe: state.subscribe,
    begin: (target: SelectedUploadTarget): UploadReadAttempt | undefined => {
      const current = state.read();
      const same = current.status !== "idle" && sameUploadTarget(current.target, target);
      if (same && current.status === "running") return undefined;
      const attempt: UploadReadAttempt = { status: "running", target,
        ...(same && current.upload !== undefined ? { upload: current.upload } : {}) };
      state.publish(attempt);
      return attempt;
    },
    owns,
    complete: (attempt: UploadReadAttempt, scope: ProjectRequestScope | undefined,
      result: { status: "success"; response: UploadMetadata } | DiscoveryAttemptFailure) => {
      if (!owns(attempt, scope)) return;
      state.publish(result.status === "success"
        ? { status: "success", target: attempt.target, upload: result.response }
        : { ...attempt, status: "error", message: "message" in result ? result.message : result.title });
    },
    acceptMetadata: (target: SelectedUploadTarget, upload: UploadMetadata) => {
      const current = state.read();
      if (current.status !== "idle" && sameUploadTarget(current.target, target)) {
        state.publish({ status: "success", target: current.target, upload });
      }
    },
    acceptDeletion: (target: SelectedUploadTarget) => {
      const current = state.read();
      if (current.status !== "idle" && sameUploadTarget(current.target, target)) state.publish({ status: "idle" });
    },
    reset: () => state.publish({ status: "idle" })
  };
}
export type SelectedUploadController = ReturnType<typeof createSelectedUploadController>;
