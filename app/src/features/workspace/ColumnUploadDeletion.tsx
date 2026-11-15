import { SymbolButton } from "../../ui/SymbolButton";
import type { SelectedUploadState } from "./selected-upload-state";
import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import { DeleteIcon } from "../../ui/DeleteIcon";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailFacts } from "../../ui/DetailFacts";
import { StatusIcon } from "../../ui/StatusDisplay";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { OperationInterruptionButton } from "../../ui/OperationInterruptionButton";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { uploadDeletionMatchesScope, type UploadDeletionState } from "./upload-deletion-state";
import type { ProjectRequestScope } from "./project-request-scope";
import type { WorkspaceCommands } from "./workspace-view";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

/**
 * @displayWhen Upload deletion is unconfirmed and retry has not been blocked by a response.
 * @evidence A captured Upload may be deleted or inaccessible; missing-list or missing-resource observations do not establish that this deletion succeeded.
 */
const UPLOAD_DELETION_MISSING_MESSAGE = "We cannot confirm this deletion just because the Upload is missing. It may have been deleted or may be unavailable.";

/** Keeps uncertain deletion visible even when the Upload has disappeared from the current list. */
export function ColumnUploadDeletion({ state, scope, ready, commands }: Readonly<{
  state: Exclude<UploadDeletionState, { status: "idle" }>;
  scope: ProjectRequestScope | undefined;
  ready: boolean;
  commands: WorkspaceCommands["uploadDeletion"];
}>) {
  const matches = scope !== undefined && uploadDeletionMatchesScope(state.target, scope);
  const original = state.target.scope;
  return <DetailCard reference={null}>
    <DetailCardContent>
      <DetailCardHeader accessory={state.status === "unconfirmed" || state.status === "committed" ? null : <StatusIcon mark="progress" label="Deleting Upload" />}>
        <strong><ColumnOpaqueIdentifier value={state.target.upload.uploadRef} label={REFERENCE_LABELS.upload} /></strong>
      </DetailCardHeader>
      {state.status === "committed" ? <p>Deletion confirmed. Updating Uploads.</p> : state.status !== "unconfirmed" ? <OperationInterruptionButton
        label={state.status === "preparing" ? "Cancel deletion preparation" : "Stop waiting for deletion"}
        onClick={() => commands.interrupt(state)} /> : <>
        <p>{state.retry === "blocked"
          ? "Retry is unavailable for this response. The deletion remains unconfirmed."
          : UPLOAD_DELETION_MISSING_MESSAGE}</p>
        <div className="column-workspace__actions">
            <SymbolButton
              label="Retry deletion"
              symbol="↻"
              disabled={!ready || !matches || state.retry === "blocked"}
              busy={false}
              onClick={() => commands.retry(state)}
            />
            <SymbolButton
              label="Forget recovery"
              symbol="×"
              disabled={false}
              busy={false}
              onClick={() => commands.discard(state)}
            />
        </div>
        <InlineDisclosure label="Deletion recovery">
          <p>{state.message}</p>
          <DetailFacts>
            <dt>{METADATA_LABELS.apiOrigin}</dt><dd>{original.apiOrigin}</dd>
            <dt>{RESOURCE_LABELS.project}</dt><dd><ColumnOpaqueIdentifier value={original.projectRef} label={METADATA_LABELS.recoveryProject} /></dd>
            <dt>{METADATA_LABELS.signedBy}</dt><dd><ColumnOpaqueIdentifier value={original.principalRef} label={METADATA_LABELS.recoveryUser} /></dd>
          </DetailFacts>
          <p>This recovery requires the listed API and Project and a credential for the account shown under “Signed by”.</p>
          <p>Forgetting recovery stops tracking this attempt. It does not undo deletion.</p>
        </InlineDisclosure>
      </>}
    </DetailCardContent>
  </DetailCard>;
}

/** Initial deletion requires the current detail observation, including Uploads outside loaded pages. */
export function ColumnUploadDeletionAction({ selected, state, blocked, commands }: Readonly<{
  selected: SelectedUploadState; state: UploadDeletionState; blocked: boolean;
  commands: WorkspaceCommands["uploadDeletion"];
}>) {
  if (selected.status !== "success") return null;
  return <ArmedDestructiveAction key={JSON.stringify(selected.target)}
    label="Delete Upload" confirmationLabel="Delete Upload?" symbol={<DeleteIcon />}
    blocked={blocked || state.status !== "idle"}
    onConfirm={() => commands.start({ scope: selected.target.scope, upload: selected.upload })} />;
}
