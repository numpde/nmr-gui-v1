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

export function ColumnUploadTransfer({ state, scope, ready, commands }: Readonly<{
  state: UploadTransferState; scope: ProjectRequestScope | undefined; ready: boolean;
  commands: WorkspaceCommands["uploadTransfer"];
}>) {
  if (state.status === "running" || state.status === "recovery") {
    const recovery = state.status === "recovery" ? state : undefined;
    return <DetailCard>
      <DetailCardHeader>{state.transfer.file.name}</DetailCardHeader>
      <DetailCardContent>
        <p>{state.transfer.reservation.byteLength} bytes</p>
        {state.step.kind === "reserve" ? null : <ColumnOpaqueIdentifier value={state.step.upload.uploadRef} label="Upload reference" />}
        {state.status === "running" ? <p role="status">{
          state.step.kind === "reserve" ? "Reserving upload." : state.step.kind === "publish" ? "Publishing file." : "Finalizing upload."
        }</p> : null}
        {recovery === undefined ? null : <>
          <p role="alert">{recovery.failure.message}</p>
          {recovery.failure.evidence?.problem.requestId === undefined ? null : <p>Request ID: {recovery.failure.evidence?.problem.requestId}</p>}
          {recovery.retry === "operator" ? <OperatorUploadRecovery recovery={recovery}
            enabled={ready && scope !== undefined && uploadRecoveryMatchesScope(recovery, scope)}
            retry={() => commands.retryAfterDiagnosis(recovery)} /> : <>
            {recovery.retry === "republish" ? <p>The bytes may be incomplete, or removal may have begun. You can try publishing the same file to this Upload again.</p> : null}
            {recovery.step.kind === "finalize" && recovery.retry === "same-step"
              ? <p>This checks the stored bytes and finalizes the Upload if complete. It does not resend the file.</p> : null}
            <button type="button" disabled={!ready || scope === undefined || !uploadRecoveryMatchesScope(recovery, scope)}
              onClick={() => commands.retry(recovery)}>{recovery.retry === "republish" ? "Republish same file" : recovery.step.kind === "finalize" ? "Finalize upload" : "Retry upload step"}</button>
          </>}
          <DetailFacts>
            <dt>API origin</dt><dd>{state.transfer.scope.apiOrigin}</dd>
            <dt>Project</dt><dd><ColumnOpaqueIdentifier label="Recovery Project" value={state.transfer.scope.projectRef} /></dd>
            <dt>Signed by</dt><dd><ColumnOpaqueIdentifier label="Recovery user" value={state.transfer.scope.principalRef} /></dd>
          </DetailFacts>
          <p>Use this user and Project at this API to resume. Keep this tab open to retain the selected file.</p>
          <p>Forgetting recovery releases the local file. It does not delete the Upload from the API.</p>
          <button type="button" onClick={() => commands.discard(recovery)}>Forget local upload recovery</button>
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
    <DetailCardHeader>Upload a file</DetailCardHeader>
    <DetailCardContent>
      {finalized ? <p role="status">Upload finalized.</p> : null}
      <form onSubmit={(event) => {
        event.preventDefault();
        if (scope !== undefined && file !== null) commands.start(scope, file, description);
      }}>
        <label>File<input type="file" aria-label="File to upload" disabled={!ready || scope === undefined}
          onChange={(event) => setFile(event.currentTarget.files?.[0] ?? null)} /></label>
        <label>Description<textarea aria-label="Upload description" value={description}
          onChange={(event) => setDescription(event.currentTarget.value)} /></label>
        {!isUploadDescription(description) ? <p role="alert">Use at most 4096 characters, without NUL or incomplete Unicode characters.</p> : null}
        {file?.size === 0 ? <p role="alert">Select a nonempty file.</p> : null}
        <button type="submit" disabled={!ready || scope === undefined || file === null || file.size === 0 || !isUploadDescription(description)}>Upload file</button>
      </form>
    </DetailCardContent>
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
