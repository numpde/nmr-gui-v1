import { useDescriptionDraft } from "./use-description-draft";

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
  saveLabel: "Save description";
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
  selected: SelectedJobDetailsView
): SelectedJobDescriptionEditor {
  const currentDescription = selected.currentDescription;
  const editor = useDescriptionDraft(currentDescription);
  const { draft, changed } = editor;

  const update = selected.descriptionUpdate;
  const unconfirmed = update.kind === "unconfirmed" ? update : null;
  const notTracked = update.kind === "not-tracked" ? update : null;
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
    saveLabel: "Save description",
    statusMessage: unconfirmed !== null
      ? "Read the current description before saving again."
      : notTracked !== null ? "Resume recovery to read the current description before saving again." : "",
    recovery: unconfirmed ?? notTracked,
    changeDraft: editor.changeDraft,
    resetDraft: editor.resetDraft,
    restoreAttempted: update.kind === "observed" && update.attemptedDescription !== draft
      ? () => editor.changeDraft(update.attemptedDescription) : null
  };
}
