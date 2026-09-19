import type { SelectedUploadState } from "./selected-upload-state";
import { uploadDownloadIsActive, type UploadDownloadState } from "./upload-download-state";
import { uploadDeletionTargets, type UploadDeletionState } from "./upload-deletion-state";
import type { WorkspaceCommands } from "./workspace-view";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { formatByteCount } from "../../ui/format-byte-count";

export function ColumnUploadDownloadAction({ selected, state, deletion, ready, commands }: Readonly<{
  selected: SelectedUploadState; state: UploadDownloadState; deletion: UploadDeletionState;
  ready: boolean; commands: WorkspaceCommands["uploadDownload"];
}>) {
  const active = uploadDownloadIsActive(state);
  return <>
    {selected.status !== "success" ? null : <>
      <button type="button" disabled={!ready || active || selected.upload.finalizedAt === null || uploadDeletionTargets(deletion, selected.target)}
        onClick={() => commands.start(selected.target)}>Download file</button>
      {selected.upload.finalizedAt === null ? <p>Downloading is available after finalization.</p> : null}
    </>}
  </>;
}

export function ColumnUploadDownload({ state, commands }: Readonly<{
  state: UploadDownloadState; commands: WorkspaceCommands["uploadDownload"];
}>) {
  const active = uploadDownloadIsActive(state);
  return <>
    {state.status === "idle" || state.status === "saved" || state.status === "failed" ? null : <DetailCard><DetailCardContent>
      <ColumnOpaqueIdentifier value={state.attempt.target.uploadRef} label="Download Upload reference" />
      <p role="status">
        {state.status === "choosing" ? "Choose where to save the file."
          : state.status === "authorizing" ? "Requesting download access."
          : state.status === "downloading" ? `Downloading: ${formatByteCount(state.received)} of ${formatByteCount(state.attempt.upload.byteLength)}. Finishing the file may take a moment.`
          : state.message}
      </p>
      {active ? <button type="button" onClick={commands.cancel}>Cancel download</button>
        : <button type="button" onClick={commands.dismiss}>Dismiss download status</button>}
    </DetailCardContent></DetailCard>}
  </>;
}
