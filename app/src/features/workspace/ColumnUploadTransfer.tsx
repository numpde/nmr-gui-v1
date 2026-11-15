import { uploadTransferReference } from "./upload-presentation";
import { DescriptionField } from "../../ui/DescriptionField";
/** Presents the selected File and controller-owned recovery actions without parsing file contents or retaining store credentials. */
import { useId, useRef, useState } from "react";
import { DetailFacts } from "../../ui/DetailFacts";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { isUploadDescription } from "../../api/upload-metadata";
import { type ProjectRequestScope } from "./project-request-scope";
import { uploadRecoveryMatchesScope, type UploadTransferState, type UploadTransfer } from "./upload-transfer-state";
import type { WorkspaceCommands } from "./workspace-view";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { DetailCardMetadata } from "../../ui/DetailCardMetadata";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { StatusIcon } from "../../ui/StatusDisplay";
import { formatByteCount } from "../../ui/format-byte-count";
import { FilePicker } from "../../ui/FilePicker";
import { SymbolButton } from "../../ui/SymbolButton";
import { useTabLocalRecoveryGuard } from "./use-tab-local-recovery-guard";
import { useUploadFileSelection } from "./use-upload-file-selection";
import { UPLOAD_DESCRIPTION_HINT } from "./upload-input-hints";
import { UPLOAD_LABELS } from "./upload-presentation";
import { ACTION_LABELS } from "../../ui/action-presentation";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

/**
 * @displayWhen The user can discard retained local file-transfer recovery.
 * @evidence Discard clears controller state and its File reference; it invokes neither device-file deletion nor API Upload deletion.
 */
const FORGET_UPLOAD_RECOVERY_MESSAGE = "Forgetting recovery clears the file selection kept in this tab. Your device’s file and the API’s Upload are not deleted.";

/**
 * @displayWhen A file transfer has retained recovery and displays the original API, user and Project.
 * @evidence Resumption matches API origin, principal and Project, not credential revision; the selected File is held in memory and is not restored on reload.
 */
const UPLOAD_RECOVERY_CONTEXT_MESSAGE = "Before resuming, match the API and Project shown here and select a credential for the account shown under “Signed by”. Keep this tab open without reloading to retain the selected file.";

/**
 * @displayWhen The upload form offers file selection and drag-and-drop input.
 * @evidence The shared preparation workflow packages non-ZIP inputs and validates or recompresses ZIP input before reservation.
 */
const UPLOAD_FILE_HINT = "Choose a file, or drop one file or folder here. Files and folders are packaged as ZIP archives. ZIP files are checked and may be recompressed.";

/**
 * @displayWhen Retained Upload recovery requires creating a new Upload.
 * @evidence The new-upload recovery action preserves the earlier Upload identity and cannot establish whether its bytes remain available.
 */
const NEW_UPLOAD_RECOVERY_MESSAGE = "Create a separate Upload using the retained file and description. This leaves the previous Upload unchanged and does not establish whether its bytes are available.";

/**
 * @displayWhen Retained Upload recovery offers Republish same file.
 * @evidence Retrying republishes the retained File, then calls uploadFinalize, whose contract inspects stored bytes before committing finalization.
 */
const REPUBLISH_UPLOAD_RECOVERY_MESSAGE = "Choose “Republish same file” to send the file to storage again for this Upload. After a successful transfer, the API checks it before completing the Upload.";

export function ColumnUploadTransfer({ state, scope, ready, commands, onCancel, reportIssue, draftScopeMismatch = false, draftOwnerMismatch = false, draftKey }: Readonly<{
  state: UploadTransferState; scope: ProjectRequestScope | undefined; ready: boolean;
  draftScopeMismatch?: boolean; draftOwnerMismatch?: boolean; draftKey?: string;
  commands: WorkspaceCommands["uploadTransfer"];
  onCancel: () => void;
  reportIssue: (message: string) => void;
}>) {
  if (state.status === "running" || state.status === "recovery") {
    const recovery = state.status === "recovery" ? state : undefined;
    return <DetailCard reference={uploadTransferReference(state)}>
      <DetailCardContent>
      <DetailCardHeader accessory={recovery === undefined ? <StatusIcon
        mark="progress"
        label={state.step.kind === "reserve"
          ? "Reserving upload" : state.step.kind === "publish" ? "Publishing file" : "Finalizing upload"}
      /> : null}><strong>{state.transfer.file.name}</strong></DetailCardHeader>
        <DetailCardMetadata>{formatByteCount(state.transfer.reservation.byteLength)}</DetailCardMetadata>
        <UploadUncertainties items={state.transfer.uncertainties?.filter(item => item.failure !== recovery?.failure)} />
        {recovery === undefined ? null : <>
          {recovery.transfer.publicationConfirmed ? <p>The file transfer reported success. That alone does not confirm that the Upload is finalized.</p> : null}
          {recovery.retry === "operator" ? <OperatorUploadRecovery recovery={recovery}
            enabled={ready && scope !== undefined && uploadRecoveryMatchesScope(recovery, scope)}
            retry={() => commands.retryAfterDiagnosis(recovery)} /> : <>
            {recovery.retry === "republish" ? <p>{REPUBLISH_UPLOAD_RECOVERY_MESSAGE}</p> : null}
            {recovery.retry === "new-upload" ? <p>{NEW_UPLOAD_RECOVERY_MESSAGE}</p> : null}
            {recovery.retry === "same-step" && recovery.step.kind === "finalize" ? <p>Choose “Finalize upload” to ask the API to finish this Upload or confirm that it is already finalized.</p> : null}
            <div className="column-workspace__actions">
                <SymbolButton
                  label={recovery.retry === "new-upload" ? "Create new Upload with same file" : recovery.retry === "republish" ? "Republish same file" : recovery.step.kind === "finalize" ? "Finalize upload" : "Retry upload step"}
                  symbol="↻"
                  disabled={!ready || scope === undefined || !uploadRecoveryMatchesScope(recovery, scope)}
                  busy={false}
                  onClick={() => commands.retry(recovery)}
                />
            </div>
          </>}
          <InlineDisclosure label={UPLOAD_LABELS.recovery}>
            <p>{recovery.failure.message}</p>
            {state.step.kind === "reserve" ? null : <ColumnOpaqueIdentifier value={state.step.upload.uploadRef} label={REFERENCE_LABELS.upload} />}
            {state.transfer.previousUploadRefs?.map(ref => <p key={ref}>Previous Upload: <ColumnOpaqueIdentifier value={ref} label="Previous Upload reference" />. Starting this new reservation did not change the previous Upload.</p>)}
            {recovery.failure.evidence?.problem.requestId === undefined ? null : <p>Request ID: {recovery.failure.evidence?.problem.requestId}</p>}
            <DetailFacts>
              <dt>{METADATA_LABELS.apiOrigin}</dt><dd>{state.transfer.scope.apiOrigin}</dd>
              <dt>{RESOURCE_LABELS.project}</dt><dd><ColumnOpaqueIdentifier label={METADATA_LABELS.recoveryProject} value={state.transfer.scope.projectRef} /></dd>
              <dt>{METADATA_LABELS.signedBy}</dt><dd><ColumnOpaqueIdentifier label={METADATA_LABELS.recoveryUser} value={state.transfer.scope.principalRef} /></dd>
            </DetailFacts>
            <p>{UPLOAD_RECOVERY_CONTEXT_MESSAGE}</p>
            <p>{FORGET_UPLOAD_RECOVERY_MESSAGE}</p>
            <div className="column-workspace__actions">
              <SymbolButton
                label="Forget local upload recovery"
                symbol="×"
                disabled={false}
                busy={false}
                onClick={() => commands.discard(recovery)}
              />
            </div>
          </InlineDisclosure>
        </>}
      </DetailCardContent>
    </DetailCard>;
  }
  const uncertainties = state.status === "success" && !draftOwnerMismatch && scope !== undefined
    ? state.uncertainties?.filter((item) => item.scope.apiOrigin === scope.apiOrigin && item.scope.principalRef === scope.principalRef)
    : undefined;
  return <>{state.status === "success" ? <UploadUncertainties items={uncertainties} /> : null}<UploadFileForm key={draftKey ?? (scope === undefined ? "no-project" : `${scope.apiOrigin}/${scope.credentialRevision}/${scope.projectRef}`)}
    scope={scope} ready={ready} commands={commands} onCancel={onCancel} reportIssue={reportIssue} draftScopeMismatch={draftScopeMismatch} draftOwnerMismatch={draftOwnerMismatch} /></>;
}

function UploadUncertainties({ items }: Readonly<{ items: UploadTransfer["uncertainties"] }>) {
  return <>{items?.map((item, index) => <p key={index}>
    {item.step.kind === "publish" ? "Earlier result:" : "An earlier attempt may have succeeded:"} {item.step.kind === "reserve" ? "Upload reservation" : item.step.kind === "publish" ? "File publication" : "Upload finalization"}. {item.failure.message}{" "}
    <ColumnOpaqueIdentifier value={item.step.kind === "reserve" ? item.operationRef : item.step.upload.uploadRef}
      label={item.step.kind === "reserve" ? "Earlier reservation operation" : "Earlier Upload"} /> at {item.scope.apiOrigin}. {item.step.kind === "publish" ? "This file-publication result does not confirm finalization." : "The latest result does not establish that earlier attempt’s outcome."}
  </p>)}</>;
}

function UploadFileForm({ scope, ready, commands, onCancel, reportIssue, draftScopeMismatch, draftOwnerMismatch }: Readonly<{
  scope: ProjectRequestScope | undefined; ready: boolean; onCancel: () => void; reportIssue: (message: string) => void;
  draftScopeMismatch: boolean; draftOwnerMismatch: boolean;
  commands: WorkspaceCommands["uploadTransfer"];
}>) {
  const fileHelpId = useId();
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const { selection, inputRef, chooseFile, drop } = useUploadFileSelection(message => reportIssue(`Upload preparation${scope === undefined ? "" : ` in Project ${scope.projectRef}`}: ${message}`));
  const file = selection.kind === "selected" ? selection.file : null;
  const preparing = selection.kind === "preparing";
  const [dragging, setDragging] = useState(false);
  const [description, setDescription] = useState("");
  useTabLocalRecoveryGuard(preparing || file !== null || description !== "");
  const enabled = ready && scope !== undefined;
  return <DetailCard reference={null} className="column-upload-form" data-file-drag={dragging || undefined}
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
    {draftOwnerMismatch ? <DetailCardContent>
      <p>Return to API {scope?.apiOrigin} and account {scope?.principalRef} to view this Upload draft.</p>
      <SymbolButton label={ACTION_LABELS.cancel} symbol="×" busy={false} disabled={false} onClick={onCancel} />
    </DetailCardContent> : null}
    <form hidden={draftOwnerMismatch} onSubmit={(event) => {
      event.preventDefault();
      if (enabled && scope !== undefined && file !== null) {
        commands.start(scope, file, description);
        if (file.size === 0) inputRef.current?.focus();
        else if (!isUploadDescription(description)) descriptionRef.current?.focus();
      }
    }}>
      <DetailCardContent>
        {draftScopeMismatch && scope !== undefined ? <p>Return to API {scope.apiOrigin}, account {scope.principalRef}, and Project {scope.projectRef} to upload this file.</p> : null}
        <FilePicker ref={inputRef} label="Choose file to upload"
          describedBy={fileHelpId}
          prompt={preparing ? "Preparing upload…" : "Choose file"} fileName={file?.name}
          disabled={!enabled}
          onChange={(event) => chooseFile(event.currentTarget.files?.[0] ?? null)} />
        <p id={fileHelpId}>{UPLOAD_FILE_HINT}</p>
        <span className="column-workspace__state-label" role="status">{preparing ? "Preparing upload" : ""}</span>
        <DescriptionField ref={descriptionRef} label="New Upload description" placeholder={UPLOAD_DESCRIPTION_HINT}
          value={description} onChange={setDescription} invalid={!isUploadDescription(description)} />
        <div className="column-workspace__actions">
          <SymbolButton
            label="Upload file"
            symbol="↑"
            disabled={!ready || scope === undefined || file === null}
            type="submit"
            busy={false}
          />
          <SymbolButton label={ACTION_LABELS.cancel} symbol="×" busy={false}
            disabled={false} onClick={onCancel} />
        </div>
      </DetailCardContent>
    </form>
  </DetailCard>;
}

function OperatorUploadRecovery({ recovery, enabled, retry }: Readonly<{
  recovery: Extract<UploadTransferState, { status: "recovery" }>; enabled: boolean; retry: () => void;
}>) {
  const [acknowledged, setAcknowledged] = useState<typeof recovery | null>(null);
  const confirmed = acknowledged === recovery;
  const publication = "transferProblem" in recovery.failure && recovery.failure.transferProblem !== undefined;
  const republish = recovery.step.kind === "publish";
  const action = republish ? "republishing the same file" : publication ? "checking finalization" : "retrying finalization";
  return <>
    <p>Ask the {publication ? "storage" : "API"} operator to diagnose the reported {publication ? "file-transfer" : "finalization"} problem before {action}.</p>
    <label><input type="checkbox" checked={confirmed} onChange={(event) => setAcknowledged(event.currentTarget.checked ? recovery : null)} />
      The operator confirmed that {action} for this Upload is safe.</label>
    <SymbolButton
      label={republish ? "Republish same file after diagnosis" : publication ? "Check finalization after diagnosis" : "Retry finalization after diagnosis"}
      symbol="↻"
      disabled={!enabled || !confirmed || recovery.retry !== "operator"}
      busy={false}
      onClick={retry}
    />
  </>;
}
