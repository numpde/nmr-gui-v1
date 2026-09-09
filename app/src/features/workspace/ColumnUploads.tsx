/** Displays Project Upload metadata with membership supplied by the separately observed, displayed Job. */
import { ColumnUploadAttachmentAction } from "./ColumnJobUploadSet";
import type { SelectedJob } from "./selected-job-state";
import type { JobUploadSetState } from "./job-upload-set-state";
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

export function ColumnUploads({ state, scope, commands, job, jobUploadSet, jobUploadCommands, ready }: Readonly<{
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
  const uploads = uploadDirectoryItemsForScope(state, scope);
  const nextPage = uploadDirectoryPageTarget(state);
  return <div className="column-workspace__content" data-horizontal-pan-background>
    <ColumnCollectionState current={current !== undefined} loading={current?.status === "running"}
      succeeded={current?.status === "success"} shownCount={uploads.length}
      labels={{ unknown: "Uploads unknown.", loading: "Loading uploads.", empty: "No uploads." }} />
    {current === undefined ? null : <>
      {uploads.map((upload) => <DetailCard key={upload.uploadRef}>
        <DetailCardHeader>{upload.description || "Untitled upload"}</DetailCardHeader>
        <DetailCardContent>
          <ColumnOpaqueIdentifier value={upload.uploadRef} label="Upload reference" />
          <DetailFacts>
            <dt>Size</dt><dd>{upload.byteLength} bytes</dd>
            <dt>Finalized</dt><dd>{upload.finalizedAt ?? "Not finalized"}</dd>
          </DetailFacts>
          <ColumnUploadAttachmentAction upload={upload} job={job} state={jobUploadSet} ready={ready} commands={jobUploadCommands} />
        </DetailCardContent>
      </DetailCard>)}
      {current.status === "error" ? <p role="alert">{current.message}</p> : null}
      <ColumnContinuationButton label="Load more uploads" available={nextPage !== undefined}
        busy={current.status === "running" && current.cursor !== undefined}
        blocked={current.status === "running"}
        onClick={() => nextPage !== undefined && commands.read(nextPage)} />
    </>}
  </div>;
}
