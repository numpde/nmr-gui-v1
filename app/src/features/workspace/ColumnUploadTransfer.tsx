/** Presents the selected File and controller-owned recovery actions without parsing file contents or retaining store credentials. */
import { useState } from "react";
import { DetailFacts } from "../../ui/DetailFacts";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { isUploadDescription } from "../../api/upload-metadata";
import { type ProjectRequestScope } from "./project-request-scope";
import { uploadRecoveryMatchesScope, type UploadTransferState } from "./upload-transfer-state";
import type { WorkspaceCommands } from "./workspace-view";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { DetailCardMetadata } from "../../ui/DetailCardMetadata";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { StatusIcon } from "../../ui/StatusDisplay";
import { formatByteCount } from "../../ui/format-byte-count";
import { FilePicker } from "../../ui/FilePicker";
import { ColumnSymbolButton } from "./ColumnSymbolButton";
import { useUploadFileSelection } from "./use-upload-file-selection";

export function ColumnUploadTransfer({ state, scope, ready, commands, onCancel }: Readonly<{
  state: UploadTransferState; scope: ProjectRequestScope | undefined; ready: boolean;
  commands: WorkspaceCommands["uploadTransfer"];
  onCancel: () => void;
}>) {
  if (state.status === "running" || state.status === "recovery") {
    const recovery = state.status === "recovery" ? state : undefined;
    return <DetailCard>
      <DetailCardContent>
      <DetailCardHeader accessory={recovery === undefined ? <StatusIcon
        mark="progress"
        label={state.step.kind === "reserve"
          ? "Reserving upload" : state.step.kind === "publish" ? "Publishing file" : "Finalizing upload"}
      /> : null}><strong>{state.transfer.file.name}</strong></DetailCardHeader>
        <DetailCardMetadata>{formatByteCount(state.transfer.reservation.byteLength)}</DetailCardMetadata>
        {recovery === undefined ? null : <>
          <p role="alert">{recovery.failure.message}</p>
          {recovery.retry === "operator" ? <OperatorUploadRecovery recovery={recovery}
            enabled={ready && scope !== undefined && uploadRecoveryMatchesScope(recovery, scope)}
            retry={() => commands.retryAfterDiagnosis(recovery)} /> : <>
            {recovery.retry === "republish" ? <p>The bytes may be incomplete, or removal may have begun. You can try publishing the same file to this Upload again.</p> : null}
            <div className="column-workspace__actions">
              <button type="button" disabled={!ready || scope === undefined || !uploadRecoveryMatchesScope(recovery, scope)}
                onClick={() => commands.retry(recovery)}>{recovery.retry === "republish" ? "Republish same file" : recovery.step.kind === "finalize" ? "Finalize upload" : "Retry upload step"}</button>
            </div>
          </>}
          <InlineDisclosure label="Upload recovery">
            {state.step.kind === "reserve" ? null : <ColumnOpaqueIdentifier value={state.step.upload.uploadRef} label="Upload reference" />}
            {recovery.failure.evidence?.problem.requestId === undefined ? null : <p>Request ID: {recovery.failure.evidence?.problem.requestId}</p>}
            <DetailFacts>
              <dt>API origin</dt><dd>{state.transfer.scope.apiOrigin}</dd>
              <dt>Project</dt><dd><ColumnOpaqueIdentifier label="Recovery Project" value={state.transfer.scope.projectRef} /></dd>
              <dt>Signed by</dt><dd><ColumnOpaqueIdentifier label="Recovery user" value={state.transfer.scope.principalRef} /></dd>
            </DetailFacts>
            <p>Use this user and Project at this API to resume. Keep this tab open to retain the selected file.</p>
            <p>Forgetting recovery releases the local file. It does not delete the Upload from the API.</p>
            <div className="column-workspace__actions">
              <button type="button" onClick={() => commands.discard(recovery)}>Forget local upload recovery</button>
            </div>
          </InlineDisclosure>
        </>}
      </DetailCardContent>
    </DetailCard>;
  }
  return <UploadFileForm key={scope === undefined ? "no-project" : `${scope.apiOrigin}/${scope.credentialRevision}/${scope.projectRef}`}
    scope={scope} ready={ready} commands={commands} onCancel={onCancel} />;
}

function UploadFileForm({ scope, ready, commands, onCancel }: Readonly<{
  scope: ProjectRequestScope | undefined; ready: boolean; onCancel: () => void;
  commands: WorkspaceCommands["uploadTransfer"];
}>) {
  const { selection, inputRef, chooseFile, drop } = useUploadFileSelection();
  const file = selection.kind === "selected" ? selection.file : null;
  const preparing = selection.kind === "preparing";
  const [dragging, setDragging] = useState(false);
  const [description, setDescription] = useState("");
  const enabled = ready && scope !== undefined;
  return <DetailCard className="column-upload-form" data-file-drag={dragging || undefined}
    onDragOver={(event) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = enabled ? "copy" : "none";
      setDragging(enabled);
    }}
    onDragLeave={(event) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
        setDragging(false);
      }
    }}
    onDrop={(event) => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      setDragging(false);
      if (enabled) drop(event.dataTransfer);
    }}>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (scope !== undefined && file !== null) commands.start(scope, file, description);
    }}>
      <DetailCardContent>
        <FilePicker ref={inputRef} label="Choose file to upload"
          prompt={preparing ? "Preparing folder…" : "Choose file"} fileName={file?.name}
          disabled={!enabled}
          onChange={(event) => chooseFile(event.currentTarget.files?.[0] ?? null)} />
        <span className="column-workspace__state-label" role="status">{preparing ? "Preparing folder" : ""}</span>
        <textarea className="column-workspace__plain-textarea" rows={1}
          aria-label="Upload description" placeholder="Description (optional)" value={description}
          onChange={(event) => setDescription(event.currentTarget.value)} />
        {!isUploadDescription(description) ? <p role="alert">Use at most 4096 characters, without NUL or incomplete Unicode characters.</p> : null}
        {file?.size === 0 ? <p role="alert">Select a nonempty file.</p> : null}
        {selection.kind === "failed" ? <p role="alert">{selection.message}</p> : null}
        <div className="column-workspace__actions">
          <button type="submit" disabled={!ready || scope === undefined || file === null || file.size === 0 || !isUploadDescription(description)}>Upload file</button>
          <ColumnSymbolButton label="Cancel" symbol="×" busy={false}
            disabled={false} onClick={onCancel} />
        </div>
      </DetailCardContent>
    </form>
  </DetailCard>;
}

function OperatorUploadRecovery({ recovery, enabled, retry }: Readonly<{
  recovery: Extract<UploadTransferState, { status: "recovery" }>; enabled: boolean; retry: () => void;
}>) {
  const [confirmed, setConfirmed] = useState(false);
  return <>
    <p>Finalization returned HTTP 500. Ask the API operator to diagnose this Upload before retrying.</p>
    <label><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.currentTarget.checked)} />
      The operator confirmed that retrying this Upload is safe.</label>
    <button type="button" disabled={!enabled || !confirmed || recovery.retry !== "operator"}
      onClick={retry}>Retry finalization after diagnosis</button>
  </>;
}
