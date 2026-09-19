import type { UploadMetadata } from "../../api/upload-metadata";
import { isUploadDescription } from "../../api/upload-metadata";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader, DetailCardActions } from "../../ui/DetailCardHeader";
import { DetailFacts } from "../../ui/DetailFacts";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { sameUploadTarget, type SelectedUploadTarget } from "./selected-upload-state";
import { uploadDescriptionIsActive, type UploadDescriptionState } from "./upload-description-state";
import type { ProjectRequestScope } from "./project-request-scope";
import type { WorkspaceCommands } from "./workspace-view";
import { useDescriptionDraft } from "./use-description-draft";

export function ColumnUploadDescription({ state, target, upload, ready, commands }: Readonly<{
  state: UploadDescriptionState; target: SelectedUploadTarget; upload: UploadMetadata;
  ready: boolean; commands: WorkspaceCommands["uploadDescription"];
}>) {
  const editor = useDescriptionDraft(upload.description);
  const matching = state.status !== "idle" && sameUploadTarget(state.target, target) ? state : null;
  const busy = uploadDescriptionIsActive(state);
  const invalid = !isUploadDescription(editor.draft);
  const recovery = state.status === "unconfirmed";
  return <div className="column-job-description-editor">
    <textarea aria-label="Upload description" className="column-workspace__plain-textarea"
      rows={1} value={editor.draft} readOnly={matching !== null && (busy || recovery)}
      aria-invalid={invalid} onChange={event => editor.changeDraft(event.currentTarget.value)} />
    {invalid ? <p role="alert">Use at most 4096 characters, without NUL or incomplete Unicode characters.</p> : null}
    {editor.remoteChanged ? <p>The saved description changed. Saving will replace the current description.</p> : null}
    <DetailCardActions>
      <button type="button" disabled={!ready || busy || recovery || invalid || !editor.changed}
        onClick={() => commands.save(target, editor.draft)}>Save description</button>
      <button type="button" disabled={(matching !== null && (busy || recovery)) || !editor.changed} onClick={editor.resetDraft}>Reset</button>
      {matching === null || matching.status !== "observed" || matching.description === editor.draft ? null :
        <button type="button" onClick={() => editor.changeDraft(matching.description)}>Restore attempted description</button>}
    </DetailCardActions>
    {state.status === "unconfirmed" && matching === null ? <p>Resolve the pending description update before saving another Upload.</p> : null}
  </div>;
}

/** Remains reachable while creation or another Upload is displayed. */
export function ColumnUploadDescriptionRecovery({ state, scope, ready, commands, reads }: Readonly<{
  state: UploadDescriptionState; scope: ProjectRequestScope | undefined; ready: boolean;
  commands: WorkspaceCommands["uploadDescription"]; reads: WorkspaceCommands["selectedUpload"];
}>) {
  if (state.status === "idle" || state.status === "rejected") return null;
  const sameContext = scope !== undefined && scope.apiOrigin === state.target.scope.apiOrigin &&
    scope.principalRef === state.target.scope.principalRef && scope.projectRef === state.target.scope.projectRef;
  const busy = uploadDescriptionIsActive(state);
  return <DetailCard><DetailCardContent>
    <DetailCardHeader><strong>{state.status === "unconfirmed" ? "Description update unconfirmed"
      : state.status === "observed" ? "Description recovery" : "Saving description"}</strong></DetailCardHeader>
    <ColumnOpaqueIdentifier value={state.target.uploadRef} label="Description update Upload" />
    {state.status === "unconfirmed" || state.status === "observed" ? <>
      <p>{state.status === "unconfirmed" ? "Read the current description before deciding whether to save again."
        : "The current description was read. The earlier save's outcome remains unknown."}</p>
      <DetailFacts>
        <dt>API origin</dt><dd>{state.target.scope.apiOrigin}</dd>
        <dt>Project</dt><dd><ColumnOpaqueIdentifier value={state.target.scope.projectRef} label="Recovery Project" /></dd>
        <dt>Signed by</dt><dd><ColumnOpaqueIdentifier value={state.target.scope.principalRef} label="Recovery user" /></dd>
      </DetailFacts>
      <button type="button" disabled={!ready || !sameContext}
        onClick={() => scope !== undefined && reads.select({ ...state.target, scope })}>Read current description</button>
      <p>Forgetting recovery does not undo the update.</p>
    </> : null}
    {busy ? <button type="button" onClick={() => commands.interrupt(state)}>
      {state.status === "preparing" ? "Cancel preparation" : "Stop waiting"}
    </button> : <button type="button" onClick={() => commands.discard(state)}>Forget description recovery</button>}
  </DetailCardContent></DetailCard>;
}
