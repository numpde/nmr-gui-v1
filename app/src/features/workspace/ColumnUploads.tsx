import { InteractiveCard } from "./InteractiveCard";
import type { SelectedUploadState, SelectedUploadTarget } from "./selected-upload-controller";
import { ColumnArmedSymbolButton } from "./ColumnArmedSymbolButton";
import { ColumnDeleteIcon } from "./ColumnDeleteIcon";
import { ColumnOperationInterruptionButton } from "./ColumnOperationInterruptionButton";
import { ColumnUploadDeletion } from "./ColumnUploadDeletion";
import { uploadDeletionIsActive, type UploadDeletionState } from "./upload-deletion-state";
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

export function ColumnUploads({ state, scope, commands, job, jobUploadSet, jobUploadCommands, ready, identityColorKey, deletion, deletionCommands, deletionBlocked, selected, onSelect }: Readonly<{
  selected: SelectedUploadState;
  onSelect: (target: SelectedUploadTarget) => void;
  deletion: UploadDeletionState;
  deletionCommands: WorkspaceCommands["uploadDeletion"];
  deletionBlocked: boolean;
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
  const uploads = [...loadedUploads, ...jobUploadSetAddedUploads(jobUploadSet, jobScope).filter((added) =>
    !loadedUploads.some((upload) => upload.uploadRef === added.uploadRef))];
  const refs = jobUploadSetObservedRefs(jobUploadSet, jobScope);
  const inventory = new Set([...(refs ?? []), ...(jobUploadSetDisplayedRefs(jobUploadSet, jobScope) ?? []),
    ...(refs !== undefined && "uploadRefs" in jobUploadSet.view ? jobUploadSet.view.uploadRefs : [])]);
  const offPageRefs = [...inventory].filter((ref) => !uploads.some((upload) => upload.uploadRef === ref));
  const nextPage = uploadDirectoryPageTarget(state);
  const active = uploadDeletionIsActive(deletion) ? deletion : undefined;
  const activeVisible = active !== undefined && scope !== undefined && sameProjectRequestScope(active.target.scope, scope) &&
    uploads.some(upload => upload.uploadRef === active.target.upload.uploadRef);
  function activation(uploadRef: SelectedUploadTarget["uploadRef"]) {
    return { label: `Show Upload ${uploadRef}`, disabled: !ready || scope === undefined,
      selected: selected.status !== "idle" && selected.target.uploadRef === uploadRef,
      onActivate: () => { if (scope !== undefined) onSelect({ scope, uploadRef }); } };
  }
  return <>
    {deletion.status !== "idle" && (deletion.status === "unconfirmed" || !activeVisible) ?
      <ColumnUploadDeletion state={deletion} scope={scope} ready={ready && !deletionBlocked} commands={deletionCommands} /> : null}
    {uploads.map((upload) => <InteractiveCard key={upload.uploadRef} identityColor={uploadIdentityColor(upload.uploadRef, identityColorKey)}
        activation={activation(upload.uploadRef)} actions={activeVisible && active?.target.upload.uploadRef === upload.uploadRef
            ? <ColumnOperationInterruptionButton label={active.status === "preparing" ? "Cancel deletion preparation" : "Stop waiting for deletion"}
                onClick={() => deletionCommands.interrupt(active)} />
            : <ColumnArmedSymbolButton key={JSON.stringify([scope, upload.uploadRef])}
                label="Delete Upload" confirmationLabel="Delete Upload?" symbol={<ColumnDeleteIcon />}
                blocked={!ready || deletionBlocked || deletion.status !== "idle" || scope === undefined || !loadedUploads.includes(upload)}
                onConfirm={() => scope !== undefined && deletionCommands.start({ scope, upload })} />} heading={<>
            {upload.description.trim() === "" ? <strong>
              <ColumnOpaqueIdentifier value={upload.uploadRef} label="Upload reference" />
            </strong> : <ProgressiveText presentation="card-heading"
              text={upload.description} label={`Upload description for ${upload.uploadRef}`} />}
          </>}>
          <DetailFacts>
            {upload.description.trim() === "" ? null : <>
              <dt>Reference</dt><dd><ColumnOpaqueIdentifier value={upload.uploadRef} label="Upload reference" /></dd>
            </>}
            <dt>Size</dt><dd>{formatByteCount(upload.byteLength)}</dd>
            <dt>Finalized</dt><dd>{upload.finalizedAt === null ? "Not finalized" : <RelativeTime timestamp={upload.finalizedAt} />}</dd>
            <ColumnUploadMembershipFact uploadRef={upload.uploadRef} upload={upload} job={job}
              state={jobUploadSet} ready={ready} commands={jobUploadCommands} />
          </DetailFacts>
      </InteractiveCard>)}
    {offPageRefs.map((ref) => <InteractiveCard key={ref} identityColor={uploadIdentityColor(ref, identityColorKey)} activation={activation(ref)}
      heading={<strong><ColumnOpaqueIdentifier label="Upload reference" value={ref} /></strong>}>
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
