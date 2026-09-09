/** Displays Project Upload metadata with membership supplied by the separately observed, displayed Job. */
import { uploadIdentityColor } from "../../ui/identity-color";
import { RelativeTime } from "../RelativeTime";
import { ProgressiveText } from "./ProgressiveText";
import { ColumnUploadMembershipFact } from "./ColumnJobUploadSet";
import type { SelectedJob } from "./selected-job-state";
import { jobUploadSetObservedRefs, type JobUploadSetState } from "./job-upload-set-state";
import { jobRequestScope, sameJobRequestScope } from "./job-request-scope";
import type { WorkspaceCommands } from "./workspace-view";
import { ColumnContinuationButton } from "./ColumnCollectionControls";
import { ColumnCollectionState } from "./ColumnStateIndicator";
import { uploadDirectoryPageTarget, uploadDirectoryItemsForScope, type UploadReadTarget, type UploadDirectoryState } from "./upload-directory-state";
import type { ProjectRequestScope } from "./project-request-scope";
import { sameProjectRequestScope } from "./project-request-scope";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailFacts } from "../../ui/DetailFacts";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { formatByteCount } from "../../ui/format-byte-count";

export function ColumnUploads({ state, scope, commands, job, jobUploadSet, jobUploadCommands, ready, identityColorKey }: Readonly<{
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
  const edit = jobUploadSet.view.status === "editing" && jobScope !== undefined &&
    sameJobRequestScope(jobUploadSet.view.scope, jobScope) ? jobUploadSet.view : undefined;
  const uploads = [...loadedUploads, ...(edit?.additions.filter((added) =>
    !loadedUploads.some((upload) => upload.uploadRef === added.uploadRef)) ?? [])];
  const refs = jobUploadSetObservedRefs(jobUploadSet, jobScope);
  const offPageRefs = refs?.filter((ref) => !uploads.some((upload) => upload.uploadRef === ref)) ?? [];
  const nextPage = uploadDirectoryPageTarget(state);
  return <>
    {uploads.map((upload) => <DetailCard key={upload.uploadRef} style={uploadIdentityColor(upload.uploadRef, identityColorKey)}>
        <DetailCardContent>
          <DetailCardHeader>
            {upload.description.trim() === "" ? <strong>
              <ColumnOpaqueIdentifier value={upload.uploadRef} label="Upload reference" />
            </strong> : <ProgressiveText presentation="card-heading"
              text={upload.description} label={`Upload description for ${upload.uploadRef}`} />}
          </DetailCardHeader>
          <DetailFacts>
            {upload.description.trim() === "" ? null : <>
              <dt>Reference</dt><dd><ColumnOpaqueIdentifier value={upload.uploadRef} label="Upload reference" /></dd>
            </>}
            <dt>Size</dt><dd>{formatByteCount(upload.byteLength)}</dd>
            <dt>Finalized</dt><dd>{upload.finalizedAt === null ? "Not finalized" : <RelativeTime timestamp={upload.finalizedAt} />}</dd>
            <ColumnUploadMembershipFact uploadRef={upload.uploadRef} upload={upload} job={job}
              state={jobUploadSet} ready={ready} commands={jobUploadCommands} />
          </DetailFacts>
        </DetailCardContent>
      </DetailCard>)}
    {offPageRefs.map((ref) => <DetailCard key={ref} style={uploadIdentityColor(ref, identityColorKey)}>
      <DetailCardContent>
        <DetailCardHeader><strong><ColumnOpaqueIdentifier label="Attached Upload reference" value={ref} /></strong></DetailCardHeader>
        <DetailFacts>
          <ColumnUploadMembershipFact uploadRef={ref} job={job} state={jobUploadSet}
            ready={ready} commands={jobUploadCommands} />
        </DetailFacts>
      </DetailCardContent>
    </DetailCard>)}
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
