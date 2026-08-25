import { useEffect, useState } from "react";

import type {
  JobDescriptionRecoveryView,
  SelectedJobDescriptionUpdateView,
  SelectedJobDetailsView
} from "./selected-job-details-panel-model";

type DescriptionEditorState = Readonly<{
  draft: string;
  editBase: string | null;
}>;

export type SelectedJobDescriptionEditor = Readonly<{
  draft: string;
  busy: boolean;
  changed: boolean;
  remoteChanged: boolean;
  saveDisabled: boolean;
  saveLabel: "Save description" | "Retry same description";
  statusMessage: string;
  recovery: JobDescriptionRecoveryView | Extract<
    SelectedJobDescriptionUpdateView,
    { kind: "unconfirmed" | "not-tracked" }
  > | null;
  changeDraft: (draft: string) => void;
  resetDraft: () => void;
}>;

export function useSelectedJobDescriptionEditor(
  selected: SelectedJobDetailsView,
  { showSavedStatus = true }: Readonly<{ showSavedStatus?: boolean }> = {}
): SelectedJobDescriptionEditor {
  const currentDescription = selected.currentDescription;
  const [editor, setEditor] = useState<DescriptionEditorState>(() => ({
    draft: currentDescription,
    editBase: null
  }));
  const { draft, editBase } = editor;

  useEffect(() => {
    setEditor((current) => {
      if (current.editBase === null) {
        return current.draft === currentDescription
          ? current
          : { draft: currentDescription, editBase: null };
      }
      return current.draft === currentDescription
        ? { draft: currentDescription, editBase: null }
        : current;
    });
  }, [currentDescription]);

  const update = selected.descriptionUpdate;
  const unconfirmed = update.kind === "unconfirmed" ? update : null;
  const notTracked = update.kind === "not-tracked" ? update : null;
  const preparing = update.kind === "preparing";
  const running = update.kind === "running";
  const busy = preparing || running;
  const changed = draft !== currentDescription;
  const retryingSameDescription = unconfirmed !== null &&
    draft === unconfirmed.description;

  return {
    draft,
    busy,
    changed,
    remoteChanged: editBase !== null &&
      currentDescription !== editBase &&
      changed,
    saveDisabled: selected.descriptionUpdateBlocked ||
      busy ||
      notTracked !== null ||
      !changed ||
      (unconfirmed !== null && !retryingSameDescription),
    saveLabel: retryingSameDescription
      ? "Retry same description"
      : "Save description",
    statusMessage: unconfirmed !== null && !retryingSameDescription
      ? "Retry the unconfirmed value exactly, or refresh jobs before sending a different edit."
      : descriptionStatus(update, draft, showSavedStatus),
    recovery: unconfirmed ?? notTracked,
    changeDraft: (nextDraft) => setEditor((current) => ({
      draft: nextDraft,
      editBase: nextDraft === currentDescription
        ? null
        : current.editBase ?? currentDescription
    })),
    resetDraft: () => setEditor({
      draft: currentDescription,
      editBase: null
    })
  };
}

function descriptionStatus(
  update: SelectedJobDescriptionUpdateView,
  draft: string,
  showSavedStatus: boolean
): string {
  switch (update.kind) {
    case "preparing":
      return "Preparing description update.";
    case "running":
      return "Saving description.";
    case "unconfirmed":
    case "not-tracked":
    case "observed":
      return update.message;
    case "saved":
      return showSavedStatus && draft === update.description
        ? "Description saved."
        : "";
    case "invalid":
      return draft === update.attemptedDescription ? update.message : "";
    case "none":
      return "";
  }
}
