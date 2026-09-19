import { useDescriptionDraft } from "./use-description-draft";

import type {
  JobDescriptionRecoveryView,
  SelectedJobDescriptionUpdateView,
  SelectedJobDetailsView
} from "./selected-job-details-panel-model";
import type { WorkspaceOutcomeReporting } from "./workspace-view";

export type SelectedJobDescriptionEditor = Readonly<{
  draft: string;
  busy: boolean;
  changed: boolean;
  invalid: boolean;
  remoteChanged: boolean;
  remoteChangeMessage: string;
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
  selected: SelectedJobDetailsView,
  outcomeReporting: WorkspaceOutcomeReporting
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
    remoteChangeMessage: `Current saved description: ${currentDescription}. Your draft is preserved. Saving will replace the saved description.`,
    saveDisabled: selected.descriptionUpdateBlocked ||
      busy ||
      notTracked !== null ||
      !changed ||
      unconfirmed !== null,
    saveLabel: "Save description",
    statusMessage: unconfirmed !== null
      ? `${unconfirmed.message} Refresh jobs to read the current description before saving again. Your draft is preserved.`
      : descriptionStatus(
        update,
        draft,
        outcomeReporting
      ),
    recovery: unconfirmed ?? notTracked,
    changeDraft: editor.changeDraft,
    resetDraft: editor.resetDraft,
    restoreAttempted: update.kind === "observed" && update.attemptedDescription !== draft
      ? () => editor.changeDraft(update.attemptedDescription) : null
  };
}

function descriptionStatus(
  update: SelectedJobDescriptionUpdateView,
  draft: string,
  outcomeReporting: WorkspaceOutcomeReporting
): string {
  switch (update.kind) {
    case "preparing":
    case "running":
      return outcomeReporting === "inline"
        ? update.kind === "preparing"
          ? "Preparing description update."
          : "Saving description."
        : "";
    case "unconfirmed":
    case "not-tracked":
    case "observed":
      return update.message;
    case "saved":
      return outcomeReporting === "inline" && draft === update.description
        ? "Description saved."
        : "";
    case "input-invalid":
      return draft === update.attemptedDescription
        ? update.message
        : "";
    case "update-failed":
      return outcomeReporting === "inline" &&
        draft === update.attemptedDescription
        ? update.message
        : "";
    case "none":
      return "";
  }
}
