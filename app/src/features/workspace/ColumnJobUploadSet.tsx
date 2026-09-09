/** Projects observed Job membership independently of metadata pagination, retaining controls for attachments absent from loaded pages. */
import type { UploadMetadata } from "../../api/upload-metadata";
import { JOB_UPLOAD_SET_MAX_ITEMS } from "../../api/job-upload-set";
import { DetailFacts } from "../../ui/DetailFacts";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardMetadata } from "../../ui/DetailCardMetadata";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { ColumnStateSymbol } from "./ColumnStateIndicator";
import { ColumnRefreshButton } from "./ColumnCollectionControls";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { jobRequestScope, sameJobRequestScope } from "./job-request-scope";
import { jobUploadSetForScope, jobUploadSetObservedRefs, jobUploadSetIsChanging,
  type JobUploadSetState } from "./job-upload-set-state";
import type { SelectedJob } from "./selected-job-state";
import type { WorkspaceCommands } from "./workspace-view";

type Props = Readonly<{
  job: SelectedJob | undefined;
  state: JobUploadSetState;
  ready: boolean;
  commands: WorkspaceCommands["jobUploadSet"];
}>;

export function ColumnJobUploadSet({ job, state, ready, commands, uploads }: Props & Readonly<{ uploads: readonly UploadMetadata[] }>) {
  const scope = job === undefined ? undefined : jobRequestScope(job.target.scope, job.target.selection);
  const observation = jobUploadSetForScope(state, scope);
  const refs = jobUploadSetObservedRefs(state, scope);
  const linkedOnly = refs?.filter((ref) => !uploads.some((upload) => upload.uploadRef === ref)) ?? [];
  const current = scope !== undefined && state.view.status !== "idle" && sameJobRequestScope(state.view.scope, scope);
  const changing = current && jobUploadSetIsChanging(state);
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
    {job === undefined ? null : <DetailCard>
      <DetailCardHeader accessory={changing
        ? <ColumnStateSymbol kind="loading" label="Updating attachments" />
        : refs === undefined
        ? <ColumnStateSymbol kind="unknown" label="Attachments unknown" />
        : <DetailCardMetadata>{refs.length} {refs.length === 1 ? "attachment" : "attachments"}</DetailCardMetadata>}
        actions={<ColumnRefreshButton label="Read Job attachments"
        busy={current && state.view.status === "reading"} disabled={!ready || changing || job.observation !== "current"}
        onClick={() => commands.read(job)} />}>Job attachments</DetailCardHeader>
      <DetailCardContent>
        <ColumnOpaqueIdentifier label="Job reference" value={job.target.selection} />
        {current && state.view.status === "error" ? <p role="alert">{state.view.message}</p> : null}
        {linkedOnly.map((ref) => <DetailCardContent key={ref}>
          <ColumnOpaqueIdentifier label="Attached Upload reference" value={ref} />
          <div className="column-workspace__actions">
            <button type="button" disabled={!ready || observation === undefined || state.recovery !== null || job.observation !== "current" || job.snapshot.state === "cancelled"}
              onClick={() => observation !== undefined && commands.detach(observation, job, ref)}>Detach from Job</button>
          </div>
        </DetailCardContent>)}
      </DetailCardContent>
    </DetailCard>}
  </>;
}

export function ColumnUploadAttachmentAction({ upload, job, state, ready, commands }: Props & Readonly<{ upload: UploadMetadata }>) {
  if (job === undefined) return null;
  const scope = jobRequestScope(job.target.scope, job.target.selection);
  const observation = jobUploadSetForScope(state, scope);
  const refs = jobUploadSetObservedRefs(state, scope);
  if (refs === undefined) return null;
  const attached = refs.includes(upload.uploadRef);
  const pendingOnOpenJob = !attached && job.snapshot.state === "open" && upload.finalizedAt === null;
  const full = !attached && refs.length >= JOB_UPLOAD_SET_MAX_ITEMS;
  return <div className="column-workspace__actions">
    <button type="button" aria-label={`${attached ? "Detach" : "Attach"} ${upload.uploadRef} ${attached ? "from" : "to"} Job`}
      title={pendingOnOpenJob ? "Finalize this Upload before attaching it" : full ? "Attachment limit reached"
        : job.snapshot.state === "cancelled" ? "Job is cancelled" : undefined}
      disabled={!ready || observation === undefined || state.recovery !== null || job.observation !== "current" || job.snapshot.state === "cancelled" || pendingOnOpenJob || full}
      onClick={() => {
        if (observation === undefined) return;
        if (attached) commands.detach(observation, job, upload.uploadRef);
        else commands.attach(observation, job, upload);
      }}>{attached ? "Detach from Job" : "Attach to Job"}</button>
  </div>;
}
