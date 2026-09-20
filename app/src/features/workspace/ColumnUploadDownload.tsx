import { DetailCardHeader, DetailCardActions } from "../../ui/DetailCardHeader";
import { StatusIcon } from "../../ui/StatusDisplay";
import { ColumnOperationInterruptionButton } from "./ColumnOperationInterruptionButton";
import type { SelectedUploadState } from "./selected-upload-state";
import { uploadDownloadIsActive, type UploadDownloadState } from "./upload-download-state";
import { uploadDeletionTargets, type UploadDeletionState } from "./upload-deletion-state";
import type { WorkspaceCommands } from "./workspace-view";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { formatByteCount } from "../../ui/format-byte-count";
import { SymbolButton } from "../../ui/SymbolButton";

export function ColumnUploadDownloadAction({ selected, state, deletion, ready, commands }: Readonly<{
  selected: SelectedUploadState; state: UploadDownloadState; deletion: UploadDeletionState;
  ready: boolean; commands: WorkspaceCommands["uploadDownload"];
}>) {
  const active = uploadDownloadIsActive(state);
  return <>
    {selected.status !== "success" ? null : <>
      <SymbolButton label="Download file" symbol={<DownloadIcon />} busy={false}
        disabled={!ready || active || selected.upload.finalizedAt === null || uploadDeletionTargets(deletion, selected.target)}
        onClick={() => commands.start(selected.target)} />
      {selected.upload.finalizedAt === null ? <p>Downloading is available after finalization.</p> : null}
    </>}
  </>;
}

function DownloadIcon() {
  return <svg viewBox="0 0 24 24">
    <path d="M12 3v12m-5-5 5 5 5-5M5 16v5h14v-5" />
  </svg>;
}

export function ColumnUploadDownload({ state, commands }: Readonly<{
  state: UploadDownloadState; commands: WorkspaceCommands["uploadDownload"];
}>) {
  const active = uploadDownloadIsActive(state);
  return <>
    {state.status === "idle" || state.status === "saved" || state.status === "failed" ? null : <DetailCard><DetailCardContent>
      <DetailCardHeader accessory={active ? <StatusIcon mark="progress" label={state.status === "stopping" ? "Stopping download" : "Downloading"} /> : null}>
        <strong>{state.status === "stopping" ? "Stopping download" : active ? "Downloading file" : "Download cancelled"}</strong>
      </DetailCardHeader>
      <ColumnOpaqueIdentifier value={state.attempt.target.uploadRef} label="Download Upload reference" />
      <p role="status">
        {state.status === "choosing" ? "Choose where to save the file."
          : state.status === "authorizing" ? "Requesting download access."
          : state.status === "downloading" ? `Downloading: ${formatByteCount(state.received)} of ${formatByteCount(state.attempt.upload.byteLength)}. Finishing the file may take a moment.`
          : state.status === "stopping" ? "Waiting for file operations to finish. The file may still be saved if completion is already underway."
          : state.message}
      </p>
      <DetailCardActions>
        {state.status === "stopping" ? null : active ? <ColumnOperationInterruptionButton label="Cancel download" onClick={commands.cancel} />
          : <button type="button" onClick={commands.dismiss}>Dismiss download status</button>}
      </DetailCardActions>
    </DetailCardContent></DetailCard>}
  </>;
}
