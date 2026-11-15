import { DetailCardHeader, DetailCardActions } from "../../ui/DetailCardHeader";
import { StatusIcon } from "../../ui/StatusDisplay";
import { OperationInterruptionButton } from "../../ui/OperationInterruptionButton";
import type { SelectedUploadState } from "./selected-upload-state";
import { uploadDownloadIsActive, type UploadDownloadState } from "./upload-download-state";
import { uploadDeletionTargets, type UploadDeletionState } from "./upload-deletion-state";
import type { WorkspaceCommands } from "./workspace-view";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { SymbolButton } from "../../ui/SymbolButton";
import { UPLOAD_LABELS } from "./upload-presentation";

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
  if (state.status !== "preparing") return null;
  return <DetailCard reference={null}><DetailCardContent>
    <DetailCardHeader accessory={<StatusIcon mark="progress" label={UPLOAD_LABELS.preparingDownload} />}>
      <strong>{UPLOAD_LABELS.preparingDownload}</strong>
    </DetailCardHeader>
    <ColumnOpaqueIdentifier value={state.attempt.target.uploadRef} label="Download Upload reference" />
    <p role="status">Requesting download access.</p>
    <DetailCardActions>
      <OperationInterruptionButton label="Cancel download" onClick={commands.cancel} />
    </DetailCardActions>
  </DetailCardContent></DetailCard>;
}
