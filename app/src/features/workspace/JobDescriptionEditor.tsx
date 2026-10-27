import type { ReactNode } from "react";
import { DescriptionEditor } from "../../ui/DescriptionEditor";
import { JOB_DESCRIPTION_HINT } from "./job-input-hints";
import type { SelectedJobDescriptionEditor } from "./use-selected-job-description-editor";
import { ACTION_LABELS } from "../../ui/action-presentation";

/** Binds the shared field to Job editing policy; parents retain draft lifetime and recovery layout. */
export function JobDescriptionEditor({ editor, savedDescription, statusId, onSave, onCancelPreparation, children }: Readonly<{
  editor: SelectedJobDescriptionEditor;
  savedDescription: string;
  statusId: string;
  onSave: (description: string) => void;
  onCancelPreparation?: (() => void) | undefined;
  children: ReactNode;
}>) {
  return <DescriptionEditor
    field={{ label: "Job description", value: editor.draft, readOnly: editor.busy,
      invalid: editor.invalid, placeholder: JOB_DESCRIPTION_HINT,
      describedBy: statusId, onChange: editor.changeDraft }}
    {...(editor.remoteChanged ? { remoteDescription: savedDescription } : {})}
    busy={editor.busy} saveDisabled={editor.saveDisabled} resetDisabled={!editor.changed || editor.busy}
    save={() => onSave(editor.draft)} reset={editor.resetDraft}
    interruption={onCancelPreparation === undefined ? undefined
      : { label: ACTION_LABELS.cancelPreparation, onClick: onCancelPreparation }}
    restoreAttempted={editor.restoreAttempted}
  >{children}</DescriptionEditor>;
}
