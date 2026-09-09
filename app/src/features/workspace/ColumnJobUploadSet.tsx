/** Presents the displayed Job’s Upload summary, staged-edit actions and recovery, with shared membership facts for Upload cards. */
import { analysisIdentityColor } from "../../ui/identity-color";
import type { UploadMetadata } from "../../api/upload-metadata";
import { JOB_UPLOAD_SET_MAX_ITEMS } from "../../api/job-upload-set";
import { DetailFacts } from "../../ui/DetailFacts";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { ColumnSelectionActions } from "./ColumnSelectionActions";
import { ColumnJobMembershipFact } from "./ColumnJobMembershipFact";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { ColumnStateSymbol } from "./ColumnStateIndicator";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { jobRequestScope, sameJobRequestScope } from "./job-request-scope";
import { jobUploadSetForScope, jobUploadSetObservedRefs, jobUploadSetIsChanging, jobUploadSetIntendedRefs, sameJobUploadRecoveryAuthority,
  type JobUploadSetEdit, type JobUploadSetState } from "./job-upload-set-state";
import type { SelectedJob } from "./selected-job-state";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";
import type { SelectedJobManualReadStatus, WorkspaceCommands } from "./workspace-view";

type Props = Readonly<{
  job: SelectedJob | undefined;
  state: JobUploadSetState;
  ready: boolean;
  commands: WorkspaceCommands["jobUploadSet"];
}>;

export function ColumnJobUploadSet({ job, state, ready, commands, identityColorKey, manualReadStatus }: Props & Readonly<{ identityColorKey: number; manualReadStatus: SelectedJobManualReadStatus }>) {
  const scope = job === undefined ? undefined : jobRequestScope(job.target.scope, job.target.selection);
  const observation = jobUploadSetForScope(state, scope);
  const refs = jobUploadSetObservedRefs(state, scope);

  const current = scope !== undefined && state.view.status !== "idle" && sameJobRequestScope(state.view.scope, scope);
  const changing = current && jobUploadSetIsChanging(state);
  const loadAction = selectedJobManualReadAction(manualReadStatus, {
    blocked: !ready || job?.observation !== "current",
    busy: current && state.view.status === "reading"
  });
  const edit = current && state.view.status === "editing" ? state.view : undefined;
  const editable = ready && job?.observation === "current" &&
    job.snapshot.state !== "cancelled" && state.recovery === null;
  const pendingAdditions = job?.snapshot.state === "open" &&
    edit?.additions.some((upload) => upload.finalizedAt === null) === true;
  const count = edit !== undefined ? jobUploadSetIntendedRefs(edit).length : refs?.length;
  const summary = uploadSelectionSummary(count, edit);
  return <>
    {state.recovery === null ? null : <DetailCard>
      <DetailCardHeader>Attachment update unconfirmed</DetailCardHeader>
      <DetailCardContent>
        <p role="alert">{state.recovery.message}</p>
        <InlineDisclosure label="Attachment recovery">
          <ColumnOpaqueIdentifier label="Job reference" value={state.recovery.scope.jobRef} />
          <DetailFacts>
            <dt>API origin</dt><dd>{state.recovery.scope.apiOrigin}</dd>
            <dt>Project</dt><dd><ColumnOpaqueIdentifier label="Recovery Project" value={state.recovery.scope.projectRef} /></dd>
            <dt>Signed by</dt><dd><ColumnOpaqueIdentifier label="Recovery user" value={state.recovery.scope.principalRef} /></dd>
          </DetailFacts>
          <p>Use this user, API and Project, then select this Job and read its current attachments before making another change.</p>
          <p>Forgetting recovery clears this reminder. It does not change the Job’s attachments.</p>
          <div className="column-workspace__actions">
            <button type="button" onClick={() => state.recovery !== null && commands.discardRecovery(state.recovery)}>Forget attachment recovery</button>
          </div>
        </InlineDisclosure>
      </DetailCardContent>
    </DetailCard>}
    {job === undefined ? null : <DetailCard as="section" aria-label="Job uploads"
      style={analysisIdentityColor(job.snapshot.analysisKindRef, identityColorKey)}>
      <DetailCardContent>
        <DetailCardHeader><strong>Uploads</strong></DetailCardHeader>
        <div className="column-job-selection-summary" aria-live="polite" title={summary ?? undefined}>
          {summary !== null ? summary : <ColumnStateSymbol
            kind={loadAction.busy ? "loading" : "unknown"}
            label={loadAction.busy ? "Loading upload selection" : "Upload selection unknown"} />}
        </div>
        {current && state.view.status === "error" ? <p role="alert">{state.view.message}</p> : null}
        <ColumnSelectionActions label="upload selection"
          disabledReason={pendingAdditions ? "Unselect unfinished uploads before saving changes to an open Job." : undefined}
          mode={edit !== undefined || changing ? "save" : observation === undefined || state.recovery !== null ? "load" : "edit"}
          busy={changing || (edit === undefined && observation === undefined && loadAction.busy)}
          disabled={edit !== undefined ? !editable || pendingAdditions || (edit.additions.length === 0 && edit.removals.length === 0)
            : observation !== undefined && state.recovery === null ? !editable
            : loadAction.blocked}
          onAction={() => {
            if (edit !== undefined) commands.save(edit, job);
            else if (observation !== undefined && state.recovery === null) commands.beginEdit(observation, job);
            else commands.read(job);
          }}
          onCancel={() => { if (edit !== undefined) commands.cancelEdit(edit); }} />
      </DetailCardContent>
    </DetailCard>}
  </>;
}

function uploadSelectionSummary(count: number | undefined, edit: JobUploadSetEdit | undefined): string | null {
  if (count === undefined) return null;
  const summary = `${count} ${count === 1 ? "upload" : "uploads"} selected`;
  if (edit === undefined) return summary;
  const changes = [];
  if (edit.additions.length !== 0) changes.push(`${edit.additions.length} added`);
  if (edit.removals.length !== 0) changes.push(`${edit.removals.length} removed`);
  return `${summary} · ${changes.length === 0 ? "no changes" : changes.join(" · ")}`;
}

export function ColumnUploadMembershipFact({ uploadRef, upload, job, state, ready, commands }: Props & Readonly<{
  uploadRef: UploadMetadata["uploadRef"];
  upload?: UploadMetadata;
}>) {
  if (job === undefined) return null;
  const scope = jobRequestScope(job.target.scope, job.target.selection);
  const refs = jobUploadSetObservedRefs(state, scope);
  const current = state.view.status !== "idle" && sameJobRequestScope(state.view.scope, scope);
  const edit = current && state.view.status === "editing" ? state.view : undefined;
  const intended = edit === undefined ? refs : jobUploadSetIntendedRefs(edit);
  const attached = intended?.includes(uploadRef) ?? null;
  const pendingOnOpenJob = !attached && job.snapshot.state === "open" && upload?.finalizedAt === null;
  const full = !attached && intended !== undefined && intended.length >= JOB_UPLOAD_SET_MAX_ITEMS;
  return <ColumnJobMembershipFact selected={attached}
    editing={edit !== undefined} saving={current && jobUploadSetIsChanging(state)}
    unconfirmed={state.recovery !== null && sameJobUploadRecoveryAuthority(state.recovery.scope, scope)}
    disabled={!ready || state.recovery !== null || job.observation !== "current" ||
      job.snapshot.state === "cancelled" || pendingOnOpenJob || full}
    disabledReason={pendingOnOpenJob ? "Finalize this Upload before selecting it."
      : full ? "Attachment limit reached. Unselect an Upload before selecting another."
      : job.snapshot.state === "cancelled" ? "Job is cancelled." : undefined}
    label={`Use ${uploadRef} for this Job`} noun="upload"
    onChange={(selected) => {
      if (edit === undefined) return;
      if (!selected) commands.detach(edit, job, uploadRef);
      else if (upload !== undefined) commands.attach(edit, job, upload);
      else commands.restore(edit, job, uploadRef);
    }} />;
}
