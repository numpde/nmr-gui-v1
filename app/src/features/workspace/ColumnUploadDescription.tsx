import { uploadDeletionTargets, type UploadDeletionState } from "./upload-deletion-state";
import { isUploadDescription } from "../../api/upload-metadata";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader, DetailCardActions } from "../../ui/DetailCardHeader";
import { uploadIdentityColor } from "../../ui/identity-color";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { sameUploadTarget, type SelectedUploadState } from "./selected-upload-controller";
import { uploadDescriptionIsActive, type UploadDescriptionState } from "./upload-description-controller";
import type { ProjectRequestScope } from "./project-request-scope";
import type { WorkspaceCommands } from "./workspace-view";

export function ColumnUploadDescription({ state, selected, scope, ready, deletion, commands, reads, identityColorKey }: Readonly<{
  state: UploadDescriptionState; selected: SelectedUploadState; scope: ProjectRequestScope | undefined;
  ready: boolean; deletion: UploadDeletionState; commands: WorkspaceCommands["uploadDescription"]; reads: WorkspaceCommands["selectedUpload"];
  identityColorKey: number;
}>) {
  if (state.status === "idle") return selected.status === "success"
    ? <button type="button" disabled={!ready || uploadDeletionTargets(deletion, selected.target)} onClick={() => commands.edit(selected.target)}>Edit description</button> : null;
  const sameContext = scope !== undefined && scope.apiOrigin === state.target.scope.apiOrigin &&
    scope.principalRef === state.target.scope.principalRef && scope.projectRef === state.target.scope.projectRef;
  const displayed = selected.status !== "idle" && sameUploadTarget(selected.target, state.target);
  const busy = uploadDescriptionIsActive(state);
  const invalid = !isUploadDescription(state.description);
  return <DetailCard className="column-upload-description" style={uploadIdentityColor(state.target.uploadRef, identityColorKey)}>
    <DetailCardContent>
      <DetailCardHeader><strong>{state.status === "unconfirmed" ? "Description update unconfirmed" : "Description draft"}</strong></DetailCardHeader>
      <ColumnOpaqueIdentifier value={state.target.uploadRef} label="Description draft Upload" />
      {!displayed ? <>
        <p>This draft is retained. Return to it before starting another description edit.</p>
        <button type="button" disabled={!ready || !sameContext || busy}
          onClick={() => scope !== undefined && reads.select({ ...state.target, scope })}>Return to description draft</button>
      </> : <>
        <textarea aria-label="Edit Upload description" className="column-workspace__plain-textarea"
          rows={4} value={state.description} readOnly={busy || state.status === "unconfirmed"}
          aria-invalid={invalid} onChange={event => commands.change(state, event.currentTarget.value)} />
        {invalid ? <p role="alert">Use at most 4096 characters, without NUL or incomplete Unicode characters.</p> : null}
        <DetailCardActions>
          <button type="button" disabled={!ready || !sameContext || uploadDeletionTargets(deletion, state.target) || state.status !== "editing" ||
            selected.status !== "success" || invalid || state.description === state.base.description}
            onClick={() => commands.save(state)}>Save description</button>
          <button type="button" disabled={state.status !== "editing" || state.description === state.base.description}
            onClick={() => commands.change(state, state.base.description)}>Reset</button>
        </DetailCardActions>
      </>}
      {state.message === undefined ? null : <p role="status">{state.message}</p>}
      {state.status === "unconfirmed" ? <>
        <p>Read the current description before deciding whether to save again. Forgetting this recovery does not undo the update.</p>
        <p>Project: {state.target.scope.projectRef}. User: {state.target.scope.principalRef}. API: {state.target.scope.apiOrigin}.</p>
        <button type="button" disabled={!ready || !sameContext || selected.status === "running"}
          onClick={() => scope !== undefined && reads.select({ ...state.target, scope })}>Read current description</button>
      </> : null}
      {busy ? <>
        <p role="status">{state.status === "preparing" ? "Preparing description update." : "Saving description."}</p>
        <button type="button" onClick={() => commands.interrupt(state)}>{state.status === "preparing" ? "Cancel preparation" : "Stop waiting"}</button>
      </> : <button type="button" onClick={() => commands.discard(state)}>
        {state.status === "unconfirmed" ? "Forget description recovery" : "Discard description draft"}
      </button>}
    </DetailCardContent>
  </DetailCard>;
}
