import { workspaceMemberId } from "./workspace-member-id";
import { DetailCardMetadata } from "../../ui/DetailCardMetadata";
import { InteractiveCard } from "./InteractiveCard";
import type { SelectedUploadState, SelectedUploadTarget } from "./selected-upload-state";
/** Displays Project Upload metadata with membership supplied by the separately observed, displayed Job. */
import { uploadIdentityColor } from "../../ui/identity-color";
import { RelativeTime } from "../RelativeTime";
import { ProgressiveText } from "./ProgressiveText";
import { ColumnUploadMembershipFact } from "./ColumnJobUploadSet";
import type { SelectedJob } from "./selected-job-state";
import { jobUploadSetDisplayedRefs, jobUploadSetObservedRefs, jobUploadSetAddedUploads, type JobUploadSetState } from "./job-upload-set-state";
import { jobRequestScope } from "./job-request-scope";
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

export function ColumnUploads({ state, scope, commands, job, jobUploadSet, jobUploadCommands, ready, identityColorKey, selected, selectedVisible, onSelect }: Readonly<{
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
  return <>
    {uploads.map((upload) => {
      const displayed = currentSelected?.uploadRef === upload.uploadRef ? currentSelected : upload;
      return <InteractiveCard id={workspaceMemberId("upload", upload.uploadRef)} key={upload.uploadRef} identityColor={uploadIdentityColor(upload.uploadRef, identityColorKey)}
        activation={activation(upload.uploadRef)} heading={<>
            {descriptionFor(upload.uploadRef).trim() === "" ? <strong>
              <ColumnOpaqueIdentifier value={upload.uploadRef} label={REFERENCE_LABELS.upload} />
            </strong> : <ProgressiveText presentation="card-heading"
              text={descriptionFor(upload.uploadRef)} label={`Upload description for ${upload.uploadRef}`} />}
          </>}>
          {currentSelected?.uploadRef === upload.uploadRef && !loadedUploads.some(item => item.uploadRef === upload.uploadRef)
            ? <DetailCardMetadata>Not in the loaded list</DetailCardMetadata> : null}
          <DetailFacts>
            {descriptionFor(upload.uploadRef).trim() === "" ? null : <>
              <dt>{METADATA_LABELS.reference}</dt><dd><ColumnOpaqueIdentifier value={upload.uploadRef} label={REFERENCE_LABELS.upload} /></dd>
            </>}
            <dt>{METADATA_LABELS.size}</dt><dd>{formatByteCount(displayed.byteLength)}</dd>
            <dt>{UPLOAD_LABELS.finalized}</dt><dd>{displayed.finalizedAt === null ? UPLOAD_LABELS.notFinalized : <RelativeTime timestamp={displayed.finalizedAt} />}</dd>
            <ColumnUploadMembershipFact uploadRef={upload.uploadRef} upload={upload} job={job}
              state={jobUploadSet} ready={ready} commands={jobUploadCommands} />
          </DetailFacts>
      </InteractiveCard>; })}
    {offPageRefs.map((ref) => <InteractiveCard id={workspaceMemberId("upload", ref)} key={ref} identityColor={uploadIdentityColor(ref, identityColorKey)} activation={activation(ref)}
      heading={<strong><ColumnOpaqueIdentifier label={REFERENCE_LABELS.upload} value={ref} /></strong>}>
        <DetailFacts>
          <ColumnUploadMembershipFact uploadRef={ref} job={job} state={jobUploadSet}
            ready={ready} commands={jobUploadCommands} />
        </DetailFacts>
    </InteractiveCard>)}
    <ColumnCollectionState current={current !== undefined} loading={current?.status === "running"}
      succeeded={current?.status === "success"} shownCount={uploads.length + offPageRefs.length}
      labels={{ unknown: "Uploads unknown.", loading: "Loading uploads.", empty: "No uploads." }} />
    {current === undefined ? null : <>
      {current.status === "error" ? <p role="alert">{current.message}</p> : null}
      <ColumnContinuationButton label="Load more uploads" available={nextPage !== undefined}
        busy={current.status === "running" && current.cursor !== undefined}
        blocked={current.status === "running"}
        onClick={() => nextPage !== undefined && commands.read(nextPage)} />
    </>}
  </>;
}
