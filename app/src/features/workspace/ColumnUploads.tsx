import { ReferenceLabel } from "../../ui/ReferenceLabel";
import { workspaceMemberId } from "./workspace-member-id";
import { DetailCardMetadata } from "../../ui/DetailCardMetadata";
import { JobMembershipCard } from "./JobMembershipCard";
import type { SelectedUploadState, SelectedUploadTarget } from "./selected-upload-state";
import { uploadIdentityColor } from "../../ui/identity-color";
import { RelativeTime } from "../RelativeTime";
import { ProgressiveText } from "./ProgressiveText";
import { jobSelectionChoiceLabel, jobSelectionEditDisabledReason } from "./job-selection-presentation";
import { JOB_UPLOAD_SET_MAX_ITEMS } from "../../api/job-upload-set";
import type { JobMembershipChoice } from "./ColumnJobMembershipFact";
import type { UploadMetadata } from "../../api/upload-metadata";
import type { SelectedJob } from "./selected-job-state";
import { jobUploadSetDisplayedRefs, jobUploadSetObservedRefs, jobUploadSetAddedUploads, jobUploadSetNeedsReconciliation, jobUploadSetIsChanging, sameJobUploadRecoveryAuthority, type JobUploadSetState } from "./job-upload-set-state";
import { jobRequestScope, sameJobRequestScope } from "./job-request-scope";
import type { WorkspaceCommands } from "./workspace-view";
import { ColumnContinuationButton } from "./ColumnCollectionControls";
import { ColumnCollectionState } from "./ColumnStateIndicator";
import { uploadDirectoryPageTarget, uploadDirectoryItemsForScope, type UploadReadTarget, type UploadDirectoryState } from "./upload-directory-state";
import type { ProjectRequestScope } from "./project-request-scope";
import { sameProjectRequestScope } from "./project-request-scope";
import { DetailFacts } from "../../ui/DetailFacts";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { formatByteCount } from "../../ui/format-byte-count";
import { UPLOAD_LABELS } from "./upload-presentation";
import { METADATA_LABELS, REFERENCE_LABELS } from "../../ui/resource-presentation";

/** Displays Project Uploads with membership owned by the separately observed Job. */
export function ColumnUploads({ filter = () => true, state, scope, commands, job, jobUploadSet, jobUploadCommands, ready, identityColorKey, selected, selectedVisible, onSelect }: Readonly<{
  filter?: (content: readonly string[]) => boolean;
  selected: SelectedUploadState;
  selectedVisible: boolean;
  onSelect: (target: SelectedUploadTarget) => void;
  identityColorKey: number;
  state: UploadDirectoryState;
  job: SelectedJob | undefined;
  jobUploadSet: JobUploadSetState;
  jobUploadCommands: WorkspaceCommands["jobUploadSet"];
  ready: boolean;
  scope: ProjectRequestScope | undefined;
  commands: Readonly<{ read: (target: UploadReadTarget) => void }>;
}>) {
  const current = state.status !== "idle" && scope !== undefined && sameProjectRequestScope(state.scope, scope)
    ? state : undefined;
  const loadedUploads = uploadDirectoryItemsForScope(state, scope);
  const jobScope = job === undefined ? undefined : jobRequestScope(job.target.scope, job.target.selection);
  const selectedInScope = selected.status !== "idle" && scope !== undefined && sameProjectRequestScope(selected.target.scope, scope)
    ? selected : undefined;
  const currentSelected = selectedInScope?.upload;
  const uploads = [...loadedUploads, ...jobUploadSetAddedUploads(jobUploadSet, jobScope).filter((added) =>
    !loadedUploads.some((upload) => upload.uploadRef === added.uploadRef))];
  if (currentSelected !== undefined && !uploads.some(upload => upload.uploadRef === currentSelected.uploadRef)) uploads.push(currentSelected);
  const refs = jobUploadSetObservedRefs(jobUploadSet, jobScope);
  const inventory = new Set([...(selectedInScope === undefined ? [] : [selectedInScope.target.uploadRef]), ...(refs ?? []), ...(jobUploadSetDisplayedRefs(jobUploadSet, jobScope) ?? []),
    ...(refs !== undefined && "uploadRefs" in jobUploadSet.view ? jobUploadSet.view.uploadRefs : [])]);
  const offPageRefs = [...inventory].filter((ref) => !uploads.some((upload) => upload.uploadRef === ref));
  const descriptionFor = (uploadRef: SelectedUploadTarget["uploadRef"]) => currentSelected?.uploadRef === uploadRef
    ? currentSelected.description : loadedUploads.find(upload => upload.uploadRef === uploadRef)?.description ?? "";
  const nextPage = uploadDirectoryPageTarget(state);
  function activation(uploadRef: SelectedUploadTarget["uploadRef"]) {
    return { label: `Show Upload ${uploadRef}`, disabled: scope === undefined || (!ready && selectedInScope?.target.uploadRef !== uploadRef),
      selected: selectedVisible && selectedInScope?.target.uploadRef === uploadRef,
      onActivate: () => { if (scope !== undefined) onSelect({ scope, uploadRef }); } };
  }
  const visibleUploads = uploads.filter(upload => {
    const displayed = currentSelected?.uploadRef === upload.uploadRef ? currentSelected : upload;
    return filter([descriptionFor(upload.uploadRef), upload.uploadRef, formatByteCount(displayed.byteLength),
      displayed.finalizedAt ?? UPLOAD_LABELS.notFinalized]);
  });
  const visibleOffPageRefs = offPageRefs.filter(ref => filter([ref]));
  return <>
    {visibleUploads.map((upload) => {
      const displayed = currentSelected?.uploadRef === upload.uploadRef ? currentSelected : upload;
      return <JobMembershipCard id={workspaceMemberId("upload", upload.uploadRef)} key={upload.uploadRef} identityColor={uploadIdentityColor(upload.uploadRef, identityColorKey)}
        browsingActivation={activation(upload.uploadRef)}
        choice={uploadMembershipChoice({ uploadRef: upload.uploadRef, upload, job, state: jobUploadSet, ready, commands: jobUploadCommands })}
        heading={<>
            {descriptionFor(upload.uploadRef).trim() === "" ? <strong>
              <ColumnOpaqueIdentifier value={upload.uploadRef} label={REFERENCE_LABELS.upload} />
            </strong> : <ProgressiveText presentation="card-heading"
              text={descriptionFor(upload.uploadRef)} label={`Upload description for ${upload.uploadRef}`} />}
          </>}>
        {membership => <>
          {currentSelected?.uploadRef === upload.uploadRef && !loadedUploads.some(item => item.uploadRef === upload.uploadRef)
            ? <DetailCardMetadata>Not in the loaded list</DetailCardMetadata> : null}
          <DetailFacts>
            {descriptionFor(upload.uploadRef).trim() === "" ? null : <>
              <dt><ReferenceLabel /></dt><dd><ColumnOpaqueIdentifier value={upload.uploadRef} label={REFERENCE_LABELS.upload} /></dd>
            </>}
            <dt>{METADATA_LABELS.size}</dt><dd>{formatByteCount(displayed.byteLength)}</dd>
            <dt>{UPLOAD_LABELS.finalized}</dt><dd>{displayed.finalizedAt === null ? UPLOAD_LABELS.notFinalized : <RelativeTime timestamp={displayed.finalizedAt} />}</dd>
            {membership}
          </DetailFacts>
        </>}
      </JobMembershipCard>; })}
    {visibleOffPageRefs.map((ref) => <JobMembershipCard id={workspaceMemberId("upload", ref)} key={ref} identityColor={uploadIdentityColor(ref, identityColorKey)} browsingActivation={activation(ref)}
      choice={uploadMembershipChoice({ uploadRef: ref, job, state: jobUploadSet, ready, commands: jobUploadCommands })}
      heading={<strong><ColumnOpaqueIdentifier label={REFERENCE_LABELS.upload} value={ref} /></strong>}>
        {membership => <DetailFacts>{membership}</DetailFacts>}
    </JobMembershipCard>)}
    <ColumnCollectionState current={current !== undefined} loading={current?.status === "running"}
      succeeded={current?.status === "success"} shownCount={visibleUploads.length + visibleOffPageRefs.length}
      labels={{ unknown: "Uploads unknown.", loading: "Loading uploads.", empty: "No matching uploads." }} />
    {current === undefined ? null : <>
      {current.status === "error" ? <p role="alert">{current.message}</p> : null}
      <ColumnContinuationButton label="Load more uploads" available={nextPage !== undefined}
        busy={current.status === "running" && current.cursor !== undefined}
        blocked={current.status === "running"}
        onClick={() => nextPage !== undefined && commands.read(nextPage)} />
    </>}
  </>;
}

function uploadMembershipChoice({ uploadRef, upload, job, state, ready, commands }: Readonly<{
  uploadRef: UploadMetadata["uploadRef"];
  upload?: UploadMetadata;
  job: SelectedJob | undefined;
  state: JobUploadSetState;
  ready: boolean;
  commands: WorkspaceCommands["jobUploadSet"];
}>): JobMembershipChoice | undefined {
  if (job === undefined) return undefined;
  const scope = jobRequestScope(job.target.scope, job.target.selection);
  const intended = jobUploadSetDisplayedRefs(state, scope);
  const current = state.view.status !== "idle" && sameJobRequestScope(state.view.scope, scope);
  const edit = current && state.view.status === "editing" ? state.view : undefined;
  const attached = intended?.includes(uploadRef) ?? null;
  const pendingOnOpenJob = !attached && job.snapshot.state === "open" && upload?.finalizedAt === null;
  const full = !attached && intended !== undefined && intended.length >= JOB_UPLOAD_SET_MAX_ITEMS;
  return { selected: attached,
    editing: edit !== undefined, saving: current && jobUploadSetIsChanging(state),
    unconfirmed: jobUploadSetNeedsReconciliation(state) && state.recovery !== null && sameJobUploadRecoveryAuthority(state.recovery.scope, scope),
    disabled: !ready || jobUploadSetNeedsReconciliation(state) || jobSelectionEditDisabledReason(job) !== undefined || pendingOnOpenJob || full,
    disabledReason: jobSelectionEditDisabledReason(job) ?? (pendingOnOpenJob ? "Finalize this Upload before selecting it."
      : full ? "Attachment limit reached. Unselect an Upload before selecting another."
      : undefined),
    label: jobSelectionChoiceLabel(uploadRef), noun: "upload",
    onChange: (selected) => {
      if (edit === undefined) return;
      if (!selected) commands.detach(edit, job, uploadRef);
      else if (upload !== undefined) commands.attach(edit, job, upload);
      else commands.restore(edit, job, uploadRef);
    }
  };
}
