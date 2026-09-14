import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailFacts } from "../../ui/DetailFacts";
import { StatusIcon } from "../../ui/StatusDisplay";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { ColumnOperationInterruptionButton } from "./ColumnOperationInterruptionButton";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { uploadDeletionMatchesScope, type UploadDeletionState } from "./upload-deletion-state";
import type { ProjectRequestScope } from "./project-request-scope";
import type { WorkspaceCommands } from "./workspace-view";

/** Keeps uncertain deletion visible even when the Upload has disappeared from the current list. */
export function ColumnUploadDeletion({ state, scope, ready, commands }: Readonly<{
  state: Exclude<UploadDeletionState, { status: "idle" }>;
  scope: ProjectRequestScope | undefined;
  ready: boolean;
  commands: WorkspaceCommands["uploadDeletion"];
}>) {
  const matches = scope !== undefined && uploadDeletionMatchesScope(state.target, scope);
  const original = state.target.scope;
  return <DetailCard>
    <DetailCardContent>
      <DetailCardHeader accessory={state.status === "unconfirmed" ? null : <StatusIcon mark="progress" label="Deleting Upload" />}>
        <strong><ColumnOpaqueIdentifier value={state.target.upload.uploadRef} label="Upload reference" /></strong>
      </DetailCardHeader>
      {state.status !== "unconfirmed" ? <ColumnOperationInterruptionButton
        label={state.status === "preparing" ? "Cancel deletion preparation" : "Stop waiting for deletion"}
        onClick={() => commands.interrupt(state)} /> : <>
        <p role="alert">{state.message}</p>
        <div className="column-workspace__actions">
          <button type="button" disabled={!ready || !matches || state.retry === "blocked"} onClick={() => commands.retry(state)}>Retry deletion</button>
          <button type="button" onClick={() => commands.discard(state)}>Forget recovery</button>
        </div>
        <InlineDisclosure label="Deletion recovery">
          <DetailFacts>
            <dt>API origin</dt><dd>{original.apiOrigin}</dd>
            <dt>Project</dt><dd><ColumnOpaqueIdentifier value={original.projectRef} label="Recovery Project" /></dd>
            <dt>Signed by</dt><dd><ColumnOpaqueIdentifier value={original.principalRef} label="Recovery user" /></dd>
          </DetailFacts>
          <p>This recovery belongs to this user and Project at this API. A missing Upload does not confirm that deletion succeeded.</p>
          <p>Forgetting recovery stops tracking this attempt. It does not undo deletion.</p>
        </InlineDisclosure>
      </>}
    </DetailCardContent>
  </DetailCard>;
}
