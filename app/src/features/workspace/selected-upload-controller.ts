import { reconcileResourceValue } from "./resource-revalidation";
import { type SelectedUploadTarget, type SelectedUploadState, type UploadReadAttempt, sameUploadTarget, sameUploadResource } from "./selected-upload-state";
/** Owns one selected Upload observation independently of Job selection and list pagination. */
import type { UploadMetadata } from "../../api/upload-metadata";
import { createPublishedStateController } from "../../ui/published-state-controller";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import type { DiscoveryAttemptFailure } from "./discovery-failure";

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
      const settled: SelectedUploadState = result.status === "success"
        ? { status: "success", target: attempt.target, upload: attempt.upload === undefined ? result.response : reconcileResourceValue(attempt.upload, result.response) }
        : { ...attempt, status: "error", message: "message" in result ? result.message : result.title };
      state.publish(settled);
      return settled;
    },
    acceptMetadata: (target: SelectedUploadTarget, upload: UploadMetadata) => {
      const current = state.read();
      if (current.status !== "idle" && sameUploadTarget(current.target, target)) {
        state.publish({ status: "success", target: current.target, upload: current.upload === undefined ? upload : reconcileResourceValue(current.upload, upload) });
      }
    },
    requireRefresh: (target: SelectedUploadTarget) => {
      const current = state.read();
      if (current.status !== "idle" && sameUploadResource(current.target, target)) {
        state.publish({ ...current, status: "error", message: "Refresh Upload details before making another change." });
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
