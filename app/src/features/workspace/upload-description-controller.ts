import { type UploadDescriptionState, type UploadDescriptionAttempt, uploadDescriptionIsActive } from "./upload-description-state";
import { isUploadDescription, type UploadMetadata } from "../../api/upload-metadata";
import type { UploadDescriptionUpdateResult } from "../../api/upload-description-update";
import { createPublishedStateController } from "../../ui/published-state-controller";
import { sameUploadResource, type SelectedUploadTarget } from "./selected-upload-state";

/** Owns one submitted replacement and its recovery; unsent text belongs to the editor. */
export function createUploadDescriptionController() {
  const state = createPublishedStateController<UploadDescriptionState>({ status: "idle" });
  const owns = (candidate: UploadDescriptionAttempt) => state.read() === candidate;
  function interrupt() {
    const current = state.read();
    if (current.status === "preparing") state.publish({ status: "idle" });
    if (current.status === "running") state.publish({ ...current, status: "unconfirmed",
      message: "Stopped waiting for the description update. The API may have changed it." });
  }
  return {
    read: state.read, subscribe: state.subscribe, owns,
    begin: (target: SelectedUploadTarget, base: UploadMetadata, description: string): UploadDescriptionAttempt | undefined => {
      const current = state.read();
      if (uploadDescriptionIsActive(current) || current.status === "unconfirmed" ||
        !isUploadDescription(description) || description === base.description) return undefined;
      const attempt: UploadDescriptionAttempt = { status: "preparing", target, base, description };
      state.publish(attempt);
      return attempt;
    },
    handoff: (candidate: UploadDescriptionAttempt): UploadDescriptionAttempt | undefined => {
      if (!owns(candidate) || candidate.status !== "preparing") return undefined;
      const attempt: UploadDescriptionAttempt = { ...candidate, status: "running" };
      state.publish(attempt);
      return attempt;
    },
    settle: (candidate: UploadDescriptionAttempt, result: UploadDescriptionUpdateResult) => {
      if (!owns(candidate)) return;
      state.publish(result.status === "success" ? { status: "idle" }
        : { ...candidate, status: result.status === "unconfirmed" ? "unconfirmed" : "rejected", message: result.message });
    },
    observe: (target: SelectedUploadTarget, upload: UploadMetadata) => {
      const current = state.read();
      if (current.status !== "unconfirmed" || !sameUploadResource(current.target, target)) return;
      state.publish({ ...current, status: "observed", target, base: upload,
        message: "Current description read. The earlier save's outcome remains unknown." });
    },
    interrupt,
    resetForContext: () => {
      const current = state.read();
      if (current.status === "running") state.publish({ ...current, status: "unconfirmed",
        message: "The context changed while saving. The API may have changed the description." });
      else if (current.status !== "unconfirmed") state.publish({ status: "idle" });
    },
    discard: (candidate: UploadDescriptionAttempt) => {
      if (owns(candidate) && !uploadDescriptionIsActive(candidate)) state.publish({ status: "idle" });
    }
  };
}
export type UploadDescriptionController = ReturnType<typeof createUploadDescriptionController>;
