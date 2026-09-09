/** Presents the selected File and controller-owned recovery actions without parsing file contents or retaining store credentials. */
import { useState } from "react";
import { DetailFacts } from "../../ui/DetailFacts";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { isUploadDescription } from "../../api/upload-metadata";
import { sameProjectRequestScope, type ProjectRequestScope } from "./project-request-scope";
import { uploadRecoveryMatchesScope, type UploadTransferState } from "./upload-transfer-state";
import type { WorkspaceCommands } from "./workspace-view";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { DetailCardMetadata } from "../../ui/DetailCardMetadata";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { StatusIcon } from "../../ui/StatusDisplay";
import { formatByteCount } from "../../ui/format-byte-count";

export function ColumnUploadTransfer({ state, scope, ready, commands }: Readonly<{
  state: UploadTransferState; scope: ProjectRequestScope | undefined; ready: boolean;
  commands: WorkspaceCommands["uploadTransfer"];
}>) {
  if (state.status === "running" || state.status === "recovery") {
    const recovery = state.status === "recovery" ? state : undefined;
    return <DetailCard>
      <DetailCardHeader accessory={recovery === undefined ? <StatusIcon
        mark="progress"
        label={state.step.kind === "reserve"
          ? "Reserving upload" : state.step.kind === "publish" ? "Publishing file" : "Finalizing upload"}
      /> : null}>{state.transfer.file.name}</DetailCardHeader>
      <DetailCardContent>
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
    scope={scope} ready={ready} commands={commands}
    finalized={state.status === "success" && scope !== undefined && sameProjectRequestScope(state.scope, scope)} />;
}

function UploadFileForm({ scope, ready, commands, finalized }: Readonly<{
  scope: ProjectRequestScope | undefined; ready: boolean; finalized: boolean;
  commands: WorkspaceCommands["uploadTransfer"];
}>) {
  const [file, setFile] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  return <DetailCard>
    <DetailCardHeader accessory={finalized ? <StatusIcon mark="success" label="Upload finalized" /> : null}>Upload a file</DetailCardHeader>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (scope !== undefined && file !== null) commands.start(scope, file, description);
    }}>
      <DetailCardContent>
        <label className="column-workspace__field"><span>File</span><input type="file" aria-label="File to upload" disabled={!ready || scope === undefined}
          onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)} /></label>
        <label className="column-workspace__field"><span>Description</span><textarea aria-label="Upload description" value={description}
          onChange={(event) => setDescription(event.currentTarget.value)} /></label>
        {!isUploadDescription(description) ? <p role="alert">Use at most 4096 characters, without NUL or incomplete Unicode characters.</p> : null}
        {file?.size === 0 ? <p role="alert">Select a nonempty file.</p> : null}
        <div className="column-workspace__actions">
          <button type="submit" disabled={!ready || scope === undefined || file === null || file.size === 0 || !isUploadDescription(description)}>Upload file</button>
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
