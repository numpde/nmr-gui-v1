/** Retains one description draft and the original target of a possibly sent replacement. */
import { isUploadDescription, type UploadMetadata } from "../../api/upload-metadata";
import type { UploadDescriptionUpdateResult } from "../../api/upload-description-update";
import { createPublishedStateController } from "../../ui/published-state-controller";
import { sameUploadTarget, type SelectedUploadTarget } from "./selected-upload-controller";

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
function sameResource(left: SelectedUploadTarget, right: SelectedUploadTarget): boolean {
  return left.uploadRef === right.uploadRef && left.scope.apiOrigin === right.scope.apiOrigin &&
    left.scope.principalRef === right.scope.principalRef && left.scope.projectRef === right.scope.projectRef;
}

export function createUploadDescriptionController() {
  const state = createPublishedStateController<UploadDescriptionState>({ status: "idle" });
  const owns = (candidate: UploadDescriptionEdit) => state.read() === candidate;
  return {
    read: state.read, subscribe: state.subscribe, owns,
    edit: (target: SelectedUploadTarget, upload: UploadMetadata) => {
      if (state.read().status !== "idle") return;
      state.publish({ status: "editing", target, base: upload, description: upload.description });
    },
    change: (candidate: UploadDescriptionEdit, description: string) => {
      if (owns(candidate) && candidate.status === "editing") state.publish({ ...candidate, description });
    },
    prepare: (candidate: UploadDescriptionEdit): UploadDescriptionEdit | undefined => {
      if (!owns(candidate) || candidate.status !== "editing" || !isUploadDescription(candidate.description) ||
        candidate.description === candidate.base.description) return undefined;
      const attempt: UploadDescriptionEdit = { ...candidate, status: "preparing" };
      state.publish(attempt);
      return attempt;
    },
    handoff: (candidate: UploadDescriptionEdit): UploadDescriptionEdit | undefined => {
      if (!owns(candidate) || candidate.status !== "preparing") return undefined;
      const attempt: UploadDescriptionEdit = { ...candidate, status: "running" };
      state.publish(attempt);
      return attempt;
    },
    settle: (candidate: UploadDescriptionEdit, result: UploadDescriptionUpdateResult) => {
      if (!owns(candidate)) return;
      state.publish(result.status === "success" ? { status: "idle" }
        : { ...candidate, status: result.status === "unconfirmed" ? "unconfirmed" : "editing", message: result.message });
    },
    observe: (target: SelectedUploadTarget, upload: UploadMetadata) => {
      const current = state.read();
      if (current.status === "idle" || uploadDescriptionIsActive(current) || !sameResource(current.target, target)) return;
      if (current.status === "editing" && !sameUploadTarget(current.target, target)) return;
      const description = current.status === "editing" && current.description === current.base.description
        ? upload.description : current.description;
      const changed = current.base.description !== upload.description && description !== upload.description;
      state.publish({ ...current, status: "editing", target, base: upload, description,
        message: current.status === "unconfirmed"
          ? "Current description read. The earlier save's outcome remains unknown. Save again only if you want to replace the current description."
          : changed ? "The saved description changed. Your draft is preserved; saving will replace the current description." : current.message });
    },
    interrupt: () => {
      const current = state.read();
      if (current.status === "preparing") state.publish({ ...current, status: "editing", message: "Preparation stopped. No update was sent." });
      if (current.status === "running") state.publish({ ...current, status: "unconfirmed", message: "Stopped waiting for the description update. The API may have changed it." });
    },
    resetForContext: () => {
      const current = state.read();
      if (current.status === "running") state.publish({ ...current, status: "unconfirmed", message: "The context changed while saving. The API may have changed the description." });
      else if (current.status !== "unconfirmed") state.publish({ status: "idle" });
    },
    discard: (candidate: UploadDescriptionEdit) => {
      if (owns(candidate) && !uploadDescriptionIsActive(candidate)) state.publish({ status: "idle" });
    }
  };
}
export type UploadDescriptionController = ReturnType<typeof createUploadDescriptionController>;
