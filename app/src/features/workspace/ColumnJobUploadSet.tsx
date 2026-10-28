import { jobSelectionEditDisabledReason, jobSelectionChoiceLabel } from "./job-selection-presentation";
import { SymbolButton } from "../../ui/SymbolButton";
import type { SelectedUploadState } from "./selected-upload-state";
import { sameProjectRequestScope } from "./project-request-scope";
/** Presents the displayed Job’s Upload summary, staged-edit actions and recovery, with shared membership facts for Upload cards. */
import { analysisIdentityColor } from "../../ui/identity-color";
import type { UploadMetadata } from "../../api/upload-metadata";
import { JOB_UPLOAD_SET_MAX_ITEMS } from "../../api/job-upload-set";
import { ColumnJobRecoveryFacts } from "./ColumnJobRecoveryFacts";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { ColumnSelectionSummary } from "./ColumnSelectionSummary";
import { uploadDirectoryItemsForScope, type UploadDirectoryState } from "./upload-directory-state";
import { ColumnSelectionActions } from "./ColumnSelectionActions";
import { ColumnJobMembershipFact } from "./ColumnJobMembershipFact";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { ColumnStateSymbol } from "./ColumnStateIndicator";
import { jobRequestScope, sameJobRequestScope } from "./job-request-scope";
import { jobUploadSetNeedsReconciliation, jobUploadSetEditChanged, jobUploadSetForScope, jobUploadSetDisplayedRefs, jobUploadSetAdditionMetadata, jobUploadSetIsChanging, sameJobUploadRecoveryAuthority,
  type JobUploadSetState } from "./job-upload-set-state";
import { selectedJobRequestTarget, type SelectedJob } from "./selected-job-state";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";
import type { SelectedJobManualReadStatus, WorkspaceCommands } from "./workspace-view";
import { RESOURCE_LABELS } from "../../ui/resource-presentation";

/**
 * @displayWhen The attachment-recovery disclosure offers Forget attachment recovery.
 * @evidence Discard clears the local recovery record, including draft and observations, while preserving the current view and sending no attachment mutation.
 */
const FORGET_ATTACHMENT_RECOVERY_MESSAGE = "Forget attachment recovery clears the reminder, the draft kept here and the recovery history. It does not change the Job’s attachments or an edit already open.";

/**
 * @displayWhen Attachment recovery has a current matching Job read and retains a draft for review.
 * @evidence A later Save replaces the entire attachment list without a concurrency precondition; readback does not establish the earlier write outcome.
 */
const ATTACHMENT_RECOVERY_SAVE_MESSAGE = "Choose Edit upload selection to review your draft. Saving replaces the Job’s entire attachment list and may overwrite changes made since the last read.";

/**
 * @displayWhen The user opens recovery details before another attachment change.
 * @evidence Readback requires matching API, principal, Project and Job; it returns current membership, not an earlier receipt or proof of file-byte availability.
 */
const ATTACHMENT_RECOVERY_READ_MESSAGE = "Check that this workspace uses the API shown here. Choose a credential for the account shown under Signed by, then select this Project and Job. Choose Load upload selection to read the Job’s current attachment list before making changes.";

type Props = Readonly<{
  job: SelectedJob | undefined;
  state: JobUploadSetState;
  ready: boolean;
  commands: WorkspaceCommands["jobUploadSet"];
}>;

export function ColumnJobUploadSet({ job, state, ready, commands, identityColorKey, manualReadStatus, uploads, selectedUpload, beginEditAllowed = true }: Props & Readonly<{ identityColorKey: number; manualReadStatus: SelectedJobManualReadStatus; uploads: UploadDirectoryState; selectedUpload: SelectedUploadState; beginEditAllowed?: boolean }>) {
  const scope = job === undefined ? undefined : jobRequestScope(job.target.scope, job.target.selection);
  const observation = jobUploadSetForScope(state, scope);
  const selectedRefs = jobUploadSetDisplayedRefs(state, scope);
  const recoveryJobSelected = scope !== undefined && state.recovery !== null &&
    scope.apiOrigin === state.recovery.scope.apiOrigin &&
    scope.projectRef === state.recovery.scope.projectRef && scope.jobRef === state.recovery.scope.jobRef;
  const recoveringDisplayedJob = scope !== undefined && state.recovery !== null &&
    sameJobUploadRecoveryAuthority(state.recovery.scope, scope);

  const current = scope !== undefined && state.view.status !== "idle" && sameJobRequestScope(state.view.scope, scope);
  const changing = current && jobUploadSetIsChanging(state);
  const loadAction = selectedJobManualReadAction(manualReadStatus, {
    blocked: !ready || selectedJobRequestTarget(job) === undefined,
    busy: current && state.view.status === "reading"
  });
  const edit = current && state.view.status === "editing" ? state.view : undefined;
  const needsRead = jobUploadSetNeedsReconciliation(state);
  const selectionDisabledReason = jobSelectionEditDisabledReason(job);
  const editable = ready && selectionDisabledReason === undefined && !needsRead;
  const pendingAdditions = job?.snapshot.state === "open" && edit !== undefined &&
    jobUploadSetAdditionMetadata(edit, uploads).some((upload) => upload.finalizedAt === null);
  const metadata = new Map(uploadDirectoryItemsForScope(uploads, scope).map((upload) => [upload.uploadRef, upload]));
  if (selectedUpload.status !== "idle" && selectedUpload.upload !== undefined && scope !== undefined && sameProjectRequestScope(selectedUpload.target.scope, scope)) {
    metadata.set(selectedUpload.upload.uploadRef, selectedUpload.upload);
  }
  return <>
    {state.recovery === null ? null : <DetailCard>
      <DetailCardHeader>{state.recovery.uncertainties.length > 0 ? recoveryJobSelected
        ? "Attachment update unconfirmed" : "Previous Job’s attachment update unconfirmed"
        : recoveryJobSelected ? "Attachment draft retained" : "Previous Job’s attachment draft retained"}</DetailCardHeader>
      <DetailCardContent>
        <p role="alert">{state.recovery.message}</p>
        {state.recovery.uncertainties.map((uncertain, index) => <div key={index} role="group" aria-label="Unconfirmed attachment selection">
          <p>We don’t know whether the earlier request saved this attachment list:</p>
          {state.recovery?.latestAttemptOutcome === "unconfirmed" &&
            index === state.recovery.uncertainties.length - 1 ? null : <p>{uncertain.message}</p>}
          <ColumnSelectionSummary noun="upload" members={uncertain.intended.map((reference) => ({ reference }))} />
        </div>)}
        <div role="group" aria-label="Retained attachment draft">
          <p>Attachment list you tried to save:</p>
          <ColumnSelectionSummary noun="upload" members={state.recovery.attempt.intended.map((reference) => ({ reference }))} />
        </div>
        {recoveringDisplayedJob && state.recovery.observed !== undefined ? <>
          <p>Attachments from the last successful read:</p>
          <ColumnSelectionSummary noun="upload" members={state.recovery.observed.map((reference) => ({ reference }))} />
          <p>{ATTACHMENT_RECOVERY_SAVE_MESSAGE}</p>
        </> : <p>Choose Load upload selection to read the Job’s current attachments before deciding whether to save again.</p>}
        {recoveringDisplayedJob ? null : <p>Open Attachment recovery to check the API, Project, Job and credential needed for this update.</p>}
        <InlineDisclosure label="Attachment recovery">
          <ColumnJobRecoveryFacts jobRef={state.recovery.scope.jobRef} context={state.recovery.scope} />
          <p>{ATTACHMENT_RECOVERY_READ_MESSAGE}</p>
          <p>{FORGET_ATTACHMENT_RECOVERY_MESSAGE}</p>
          <div className="column-workspace__actions">
            <SymbolButton
              label="Forget attachment recovery"
              symbol="×"
              disabled={false}
              busy={false}
              onClick={() => state.recovery !== null && commands.discardRecovery(state.recovery)}
            />
          </div>
        </InlineDisclosure>
      </DetailCardContent>
    </DetailCard>}
    {job === undefined ? null : <DetailCard as="section" aria-label="Job uploads"
      style={analysisIdentityColor(job.snapshot.analysisKindRef, identityColorKey)}>
      <DetailCardContent>
        <DetailCardHeader><strong>{RESOURCE_LABELS.uploads}</strong></DetailCardHeader>
        <div className="column-job-selection-summary" aria-live="polite">
          {selectedRefs !== undefined ? <ColumnSelectionSummary navigateMembers noun="upload" members={selectedRefs.map((reference) => ({
            reference, label: metadata.get(reference)?.description
          }))} /> : <ColumnStateSymbol
            kind={loadAction.busy ? "loading" : "unknown"}
            label={loadAction.busy ? "Loading upload selection" : "Upload selection unknown"} />}
        </div>
        {current && state.view.status === "error" && state.view.messagePlacement === "inline"
          ? <p role="alert">{state.view.message}</p> : null}
        <ColumnSelectionActions label="upload selection"
          disabledReason={edit !== undefined || (observation !== undefined && !needsRead)
            ? selectionDisabledReason ?? (pendingAdditions ? "Unselect unfinished uploads before saving changes to an open Job." : undefined) : undefined}
          mode={edit !== undefined || changing ? "save" : observation === undefined || needsRead ? "load" : "edit"}
          busy={changing || (edit === undefined && observation === undefined && loadAction.busy)}
          disabled={edit !== undefined ? !editable || pendingAdditions || !jobUploadSetEditChanged(edit)
            : observation !== undefined && !needsRead ? !editable || !beginEditAllowed
            : loadAction.blocked}
          onAction={() => {
            if (edit !== undefined) commands.save(edit, job);
            else if (observation !== undefined && !needsRead) commands.beginEdit(observation, job);
            else commands.read(job);
          }}
          onCancel={() => { if (edit !== undefined) commands.cancelEdit(edit); }} />
      </DetailCardContent>
    </DetailCard>}
  </>;
}

export function ColumnUploadMembershipFact({ uploadRef, upload, job, state, ready, commands }: Props & Readonly<{
  uploadRef: UploadMetadata["uploadRef"];
  upload?: UploadMetadata;
}>) {
  if (job === undefined) return null;
  const scope = jobRequestScope(job.target.scope, job.target.selection);
  const intended = jobUploadSetDisplayedRefs(state, scope);
  const current = state.view.status !== "idle" && sameJobRequestScope(state.view.scope, scope);
  const edit = current && state.view.status === "editing" ? state.view : undefined;
  const attached = intended?.includes(uploadRef) ?? null;
  const pendingOnOpenJob = !attached && job.snapshot.state === "open" && upload?.finalizedAt === null;
  const full = !attached && intended !== undefined && intended.length >= JOB_UPLOAD_SET_MAX_ITEMS;
  return <ColumnJobMembershipFact selected={attached}
    editing={edit !== undefined} saving={current && jobUploadSetIsChanging(state)}
    unconfirmed={jobUploadSetNeedsReconciliation(state) && state.recovery !== null && sameJobUploadRecoveryAuthority(state.recovery.scope, scope)}
    disabled={!ready || jobUploadSetNeedsReconciliation(state) || jobSelectionEditDisabledReason(job) !== undefined || pendingOnOpenJob || full}
    disabledReason={jobSelectionEditDisabledReason(job) ?? (pendingOnOpenJob ? "Finalize this Upload before selecting it."
      : full ? "Attachment limit reached. Unselect an Upload before selecting another."
      : undefined)}
    label={jobSelectionChoiceLabel(uploadRef)} noun="upload"
    onChange={(selected) => {
      if (edit === undefined) return;
      if (!selected) commands.detach(edit, job, uploadRef);
      else if (upload !== undefined) commands.attach(edit, job, upload);
      else commands.restore(edit, job, uploadRef);
    }} />;
}
