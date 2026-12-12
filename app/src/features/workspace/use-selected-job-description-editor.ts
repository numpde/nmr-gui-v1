import { jobDescriptionRecoveryMessage } from "./selected-job-details-panel-model";
import { useDescriptionDraft, type DescriptionDrafts } from "./use-description-draft";

import type {
  JobDescriptionRecoveryView,
  SelectedJobDescriptionUpdateView,
  SelectedJobDetailsView
} from "./selected-job-details-panel-model";

export type SelectedJobDescriptionEditor = Readonly<{
  draft: string;
  busy: boolean;
  changed: boolean;
  invalid: boolean;
  remoteChanged: boolean;
  saveDisabled: boolean;
  statusMessage: string;
  recovery: JobDescriptionRecoveryView | Extract<
    SelectedJobDescriptionUpdateView,
    { kind: "unconfirmed" | "not-tracked" }
  > | null;
  changeDraft: (draft: string) => void;
  resetDraft: () => void;
  restoreAttempted: (() => void) | null;
}>;

export function useSelectedJobDescriptionEditor(
  selected: SelectedJobDetailsView,
  retention?: Readonly<{ drafts: DescriptionDrafts; key: string }>
): SelectedJobDescriptionEditor {
  const currentDescription = selected.currentDescription;
  const editor = useDescriptionDraft(currentDescription, retention);
  const { draft, changed } = editor;

  const update = selected.descriptionUpdate;
  const unconfirmed = update.kind === "unconfirmed" ? update : null;
  const notTracked = update.kind === "not-tracked" ? update : null;
  const recovery = unconfirmed ?? notTracked;
  const preparing = update.kind === "preparing";
  const running = update.kind === "running";
  const busy = preparing || running;

  return {
    draft,
    busy,
    changed,
    invalid: update.kind === "input-invalid" &&
      draft === update.attemptedDescription,
    remoteChanged: editor.remoteChanged,
    saveDisabled: selected.descriptionUpdateBlocked ||
      busy ||
      notTracked !== null ||
      !changed ||
      unconfirmed !== null,
    statusMessage: descriptionUpdateFeedback(update),
    recovery,
    changeDraft: editor.changeDraft,
    resetDraft: editor.resetDraft,
    restoreAttempted: update.kind === "observed" && update.attemptedDescription !== draft
      ? () => editor.changeDraft(update.attemptedDescription) : null
  };
}

/** Readback feedback is independent of recovery controls and Save admission. */
function descriptionUpdateFeedback(update: SelectedJobDescriptionUpdateView): string {
  switch (update.kind) {
    case "observed":
      return update.message;
    case "unconfirmed":
    case "not-tracked":
      return jobDescriptionRecoveryMessage(update.kind);
    // Progress belongs to the busy control; definitive outcomes are notified
    // by the coordinator. A subsequent read is not a definitive write outcome.
    case "none":
    case "preparing":
    case "running":
    case "saved":
    case "input-invalid":
    case "update-failed":
      return "";
  }
}
