import { SymbolButton } from "../../ui/SymbolButton";
import { StatusIcon } from "../../ui/StatusDisplay";
import type { ReactNode } from "react";
import { InlineDisclosure } from "../../ui/InlineDisclosure";
import { DetailCardActions } from "../../ui/DetailCardHeader";
import { OperationInterruptionButton } from "../../ui/OperationInterruptionButton";
import { DescriptionEditor } from "../../ui/DescriptionEditor";
import type { UploadMetadata } from "../../api/upload-metadata";
import { isUploadDescription } from "../../api/upload-metadata";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import { DetailCardHeader } from "../../ui/DetailCardHeader";
import { DetailFacts } from "../../ui/DetailFacts";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { sameUploadResource, sameUploadTarget, type SelectedUploadTarget } from "./selected-upload-state";
import { uploadDescriptionIsActive, type UploadDescriptionState } from "./upload-description-state";
import type { ProjectRequestScope } from "./project-request-scope";
import type { WorkspaceCommands } from "./workspace-view";
import { useDescriptionDraft, type DescriptionDrafts } from "./use-description-draft";
import { UPLOAD_DESCRIPTION_HINT } from "./upload-input-hints";
import { ACTION_LABELS } from "../../ui/action-presentation";
import { METADATA_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

export function ColumnUploadDescription({ state, target, upload, ready, commands, recoveryControls, descriptionDrafts }: Readonly<{
  state: UploadDescriptionState; target: SelectedUploadTarget; upload: UploadMetadata;
  ready: boolean; commands: WorkspaceCommands["uploadDescription"]; recoveryControls?: ReactNode;
  descriptionDrafts?: DescriptionDrafts;
}>) {
  const { scope, uploadRef } = target;
  const key = JSON.stringify(["upload", scope.apiOrigin, scope.principalRef, scope.projectRef, uploadRef]);
  const editor = useDescriptionDraft(upload.description, descriptionDrafts === undefined ? undefined : { drafts: descriptionDrafts, key });
  const matching = state.status !== "idle" && sameUploadTarget(state.target, target) ? state : null;
  const busy = uploadDescriptionIsActive(state);
  const invalid = !isUploadDescription(editor.draft);
  const recovery = state.status === "unconfirmed";
  return <DescriptionEditor
    field={{ label: "Upload description", value: editor.draft, readOnly: matching !== null && (busy || recovery),
      invalid, placeholder: UPLOAD_DESCRIPTION_HINT, onChange: editor.changeDraft }}
    {...(editor.remoteChanged ? { remoteDescription: upload.description } : {})}
    busy={matching !== null && busy} saveDisabled={!ready || busy || recovery || !editor.changed}
    resetDisabled={(matching !== null && (busy || recovery)) || !editor.changed}
    save={() => commands.save(target, editor.draft)} reset={editor.resetDraft}
    interruption={state.status !== "idle" && sameUploadResource(state.target, target) && busy ? {
      label: uploadDescriptionInterruptionLabel(state), onClick: () => commands.interrupt(state)
    } : undefined}
    restoreAttempted={matching?.status === "observed" && matching.description !== editor.draft
      ? () => editor.changeDraft(matching.description) : null}
  >
    {state.status === "unconfirmed" && matching === null ? <p>An earlier description save is unconfirmed. Read that Upload’s current description or forget its recovery before saving another description.</p> : null}
    {recoveryControls}
  </DescriptionEditor>;
}

/** Remains reachable while creation or another Upload is displayed. */
export function ColumnUploadDescriptionRecovery({ state, scope, ready, commands, reads, reading, inline = false }: Readonly<{
  state: UploadDescriptionState; scope: ProjectRequestScope | undefined; ready: boolean; reading: boolean; inline?: boolean;
  commands: WorkspaceCommands["uploadDescription"]; reads: WorkspaceCommands["selectedUpload"];
}>) {
  if (state.status === "idle" || state.status === "rejected") return null;
  const sameContext = scope !== undefined && scope.apiOrigin === state.target.scope.apiOrigin &&
    scope.principalRef === state.target.scope.principalRef && scope.projectRef === state.target.scope.projectRef;
  const busy = uploadDescriptionIsActive(state);
  if (inline && busy) return null;
  const content = <>
    {state.status === "unconfirmed" || state.status === "observed" ? <>
      <p>{state.status === "unconfirmed" ? "The description may already have been saved. Check it with “Read current description” before trying another save."
        : "The current description was read. We still don’t know whether the earlier save succeeded."}</p>
      <InlineDisclosure label={ACTION_LABELS.descriptionRecovery}>
        <DetailFacts>
          <dt>{METADATA_LABELS.apiOrigin}</dt><dd>{state.target.scope.apiOrigin}</dd>
          <dt>{RESOURCE_LABELS.project}</dt><dd><ColumnOpaqueIdentifier value={state.target.scope.projectRef} label={METADATA_LABELS.recoveryProject} /></dd>
          <dt>{METADATA_LABELS.signedBy}</dt><dd><ColumnOpaqueIdentifier value={state.target.scope.principalRef} label={METADATA_LABELS.recoveryUser} /></dd>
        </DetailFacts>
        <p>Forgetting recovery stops tracking this attempt. It does not undo the update.</p>
      </InlineDisclosure>
    </> : null}
    <DetailCardActions>
      {state.status === "unconfirmed" || state.status === "observed" ?
        <SymbolButton
          label="Read current description"
          symbol="↻"
          disabled={!ready || !sameContext || reading}
          aria-busy={reading}
          busy={false}
          onClick={() => scope !== undefined && reads.select({ ...state.target, scope })}
        /> : null}
      {busy ? <OperationInterruptionButton
        label={uploadDescriptionInterruptionLabel(state)}
        onClick={() => commands.interrupt(state)}
      /> : <SymbolButton
        label="Forget description recovery"
        symbol="×"
        disabled={false}
        busy={false}
        onClick={() => commands.discard(state)}
      />}
    </DetailCardActions>
  </>;
  return inline ? content : <DetailCard reference={null}><DetailCardContent>
    <DetailCardHeader accessory={busy ? <StatusIcon mark="progress" label="Saving description" /> : null}><strong>{ACTION_LABELS.descriptionUpdate}</strong></DetailCardHeader>
    <ColumnOpaqueIdentifier value={state.target.uploadRef} label="Description update Upload" />
    {content}
  </DetailCardContent></DetailCard>;
}

function uploadDescriptionInterruptionLabel(state: UploadDescriptionState): string {
  return state.status === "preparing" ? ACTION_LABELS.cancelPreparation : ACTION_LABELS.stopWaiting;
}
