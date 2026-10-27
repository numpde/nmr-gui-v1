import { ResourceRefreshButton } from "./ResourceRefreshButton";
import type { RefreshableResource } from "./refreshable-resource";
import { SymbolButton } from "../../ui/SymbolButton";
import { useEffect, useRef } from "react";
import { useFocusOwnership } from "../focus-ownership";
import type { ProviderRef } from "../../api/provider-ref";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { PreviewFacts } from "./PreviewFacts";
import { LastRefreshed } from "./LastRefreshed";
import type {
  JobProviderSelectionEditorView,
  JobProviderSelectionPanelModel,
  ProviderSelectionCandidateView
} from "./job-provider-selection-panel-model";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";
import type { SelectedJobManualReadStatus } from "./workspace-view";
import { JOB_MESSAGES } from "./job-presentation";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

export type JobProviderSelectionPanelActions = Readonly<{
  onRead: () => void;
  onBeginEdit: () => void;
  onToggleProvider: (providerRef: ProviderRef, selected: boolean) => void;
  onClearDraft: () => void;
  onPreview: () => void;
  onCancelEdit: () => void;
  onConfirm: () => void;
}>;

export type JobProviderSelectionPanelBinding = Readonly<{
  model: JobProviderSelectionPanelModel;
  actions: JobProviderSelectionPanelActions;
}>;

export type JobProviderSelectionPanelProps = JobProviderSelectionPanelBinding & Readonly<{
  refreshResource: RefreshableResource;
  manualReadStatus: SelectedJobManualReadStatus;
}>;

export function JobProviderSelectionPanel({ refreshResource,
  model,
  actions,
  manualReadStatus
}: JobProviderSelectionPanelProps) {
  const owner = useRef<HTMLElement>(null);
  const focusOwned = useFocusOwnership(owner, false);
  const editorKind = model.kind === "hidden" ? "hidden" : model.editor.kind;
  useEffect(() => {
    if (focusOwned.current && (editorKind === "preparation-failed" || editorKind === "rejected")) {
      owner.current?.querySelector<HTMLButtonElement>(".provider-selection-body button:not(:disabled)")?.focus();
    }
  }, [editorKind, focusOwned]);
  if (model.kind === "hidden") return null;
  const { context, readAction, currentSelection, failureMessage, editor, uncertainty } = model;
  const admittedReadAction = selectedJobManualReadAction(manualReadStatus, {
    blocked: readAction.state === "disabled",
    busy: readAction.state === "busy"
  });
  return (
    <section ref={owner} className="workspace-panel" aria-label="Selected Analysis providers">
      <div className="job-list-controls">
        <div>
          <h3>{RESOURCE_LABELS.analysisProviders}</h3>
          <div id="job-provider-selection-scope">
            {context.kind === "identity-conflict"
              ? <p>Provider selection is unavailable because identity details conflict for <strong>{context.jobRef}</strong>.</p>
              : context.kind === "no-job"
                ? <p>{JOB_MESSAGES.noSelection}</p>
                : <PreviewFacts facts={[{
                  label: RESOURCE_LABELS.job,
                  value: <OpaqueIdentifier value={context.jobRef} label={REFERENCE_LABELS.job} />
                }, ...(context.description === undefined ? [] : [{
                  label: METADATA_LABELS.description,
                  value: <span className="job-description">{context.description}</span>
                }])]} />}
          </div>
          <LastRefreshed timestamp={model.lastRefreshedAt} />
        </div>
        <ResourceRefreshButton
          label="Refresh provider selection"
          className="secondary-button"
          disabled={admittedReadAction.blocked}
          aria-describedby="job-provider-selection-scope"
          busy={admittedReadAction.busy}
          resource={refreshResource}
        />
      </div>
      {failureMessage === null ? null : <p role="alert">{failureMessage}</p>}
      {currentSelection === null && editor.kind === "hidden" ? null : (
        <div className="provider-selection-body">
          <CurrentProviderSelection
            currentSelection={currentSelection}
            editor={editor}
            onBeginEdit={actions.onBeginEdit}
            mutationDisabledReason={model.mutationDisabledReason}
          />
          <ProviderEditor
            editor={editor}
            mutationDisabledReason={model.mutationDisabledReason}
            actions={actions}
          />
        </div>
      )}
      {uncertainty === null ? null : (
        <section className="provider-selection-recovery" aria-label="Unconfirmed provider selection">
          <h4>{uncertainty.heading}</h4>
          <p>{uncertainty.message}</p>
          {uncertainty.latestReadFailure === null ? null : (
            <p role="alert">Latest load failed: {uncertainty.latestReadFailure}</p>
          )}
          <p>Job: <OpaqueIdentifier value={uncertainty.jobRef} label={REFERENCE_LABELS.job} />. Intended provider set:</p>
          {uncertainty.intendedProviders.length === 0 ? <p>Empty provider set.</p> : (
            <ul>{uncertainty.intendedProviders.map((provider) => <li key={provider.providerRef}>{provider.label}</li>)}</ul>
          )}
          {uncertainty.retainedContext === null ? null : (
            <PreviewFacts facts={[
              { label: METADATA_LABELS.apiOrigin, value: uncertainty.retainedContext.apiOrigin },
              { label: RESOURCE_LABELS.project, value: uncertainty.retainedContext.projectRef },
              { label: METADATA_LABELS.signedBy, value: uncertainty.retainedContext.principalRef }
            ]} />
          )}
          <p>{uncertainty.instruction}</p>
        </section>
      )}
    </section>
  );
}

function ProviderEditor({
  editor,
  mutationDisabledReason,
  actions
}: {
  editor: JobProviderSelectionEditorView;
  mutationDisabledReason: string | undefined;
  actions: JobProviderSelectionPanelActions;
}) {
  switch (editor.kind) {
    case "hidden":
      return null;
    case "edit":
      return null;
    case "draft":
      return <section className="provider-selection-workflow" aria-label="Edit provider selection">
        <h4>Intended provider selection</h4>
        {editor.candidates.length === 0 ? <p>Load the provider directory before choosing a provider.</p> : (
          <fieldset className="provider-selection-options">
            <legend className="sr-only">Intended provider selection</legend>
            {editor.candidates.map((candidate) => <ProviderCheckbox
              key={candidate.providerRef}
              candidate={candidate}
              disabledReason={mutationDisabledReason}
              onToggle={actions.onToggleProvider}
            />)}
          </fieldset>
        )}
        <div className="workflow-actions">
          <SymbolButton
            label="Clear all"
            symbol="×"
            className="secondary-button"
            {...(mutationDisabledReason === undefined ? {} : { tooltip: mutationDisabledReason })}
            disabled={mutationDisabledReason !== undefined || editor.clearDisabled}
            busy={false}
            onClick={actions.onClearDraft}
          />
          <SymbolButton
            label="Review changes"
            symbol="✓"
            className="primary-button"
            {...(mutationDisabledReason === undefined ? {} : { tooltip: mutationDisabledReason })}
            disabled={mutationDisabledReason !== undefined || editor.reviewDisabled}
            busy={false}
            onClick={actions.onPreview}
          />
          <SymbolButton
            label="Cancel editing"
            symbol="×"
            className="secondary-button"
            disabled={false}
            busy={false}
            onClick={actions.onCancelEdit}
          />
        </div>
      </section>;
    case "preview":
      return <section className="provider-selection-workflow" aria-label="Provider selection confirmation">
        <h4>Review provider selection</h4>
        <ProviderList providers={editor.intendedProviders} />
        <div className="workflow-actions">
          <SymbolButton
            label={editor.confirmation === "clear-all" ? "Confirm no providers" : "Confirm changes"}
            symbol="✓"
            className="primary-button"
            {...(mutationDisabledReason === undefined ? {} : { tooltip: mutationDisabledReason })}
            disabled={mutationDisabledReason !== undefined}
            busy={false}
            onClick={actions.onConfirm}
          />
          <SymbolButton
            label="Back to editing"
            symbol="↶"
            className="secondary-button"
            disabled={false}
            busy={false}
            onClick={actions.onCancelEdit}
          />
        </div>
      </section>;
    case "preparing":
    case "running":
      return <div className="provider-selection-workflow"><p role="status">{editor.message}</p></div>;
    case "preparation-failed":
      return <div className="provider-selection-workflow"><div className="workflow-actions">
        <SymbolButton
          label="Return to confirmation"
          symbol="↶"
          className="secondary-button"
          disabled={false}
          busy={false}
          onClick={actions.onCancelEdit}
        />
      </div></div>;
    case "rejected":
      return null;
    case "observed":
      return <div className="provider-selection-workflow">
        <p role="status">{editor.message}</p>
      </div>;
  }
}

function ProviderList({
  providers
}: {
  providers: readonly { providerRef: ProviderRef; label: string }[];
}) {
  return providers.length === 0
    ? <p>No providers selected.</p>
    : <ul className="provider-directory-list">
      {providers.map((provider) => <li key={provider.providerRef}>{provider.label}</li>)}
    </ul>;
}

function CurrentProviderSelection({
  currentSelection,
  editor,
  mutationDisabledReason,
  onBeginEdit
}: {
  currentSelection: readonly { providerRef: ProviderRef; label: string }[] | null;
  mutationDisabledReason: string | undefined;
  editor: JobProviderSelectionEditorView;
  onBeginEdit: () => void;
}) {
  if (currentSelection === null && editor.kind === "hidden") return null;

  const canEdit = editor.kind === "edit" || editor.kind === "rejected" || editor.kind === "observed";
  const editDisabled = editor.kind === "edit" ? editor.disabled : editor.kind === "rejected" || editor.kind === "observed" ? editor.editDisabled : false;
  return <section className="provider-selection-current" aria-label="Current provider selection">
    <div className="provider-selection-section-heading">
      <h4>Current selection</h4>
      {canEdit ? <EditSelectionButton disabledReason={mutationDisabledReason} disabled={editDisabled} onClick={onBeginEdit} /> : null}
    </div>
    {currentSelection === null
      ? <p>Load the provider selection to view the current providers.</p>
      : currentSelection.length === 0
        ? <p>No providers selected.</p>
        : <ProviderList providers={currentSelection} />}
  </section>;
}

function ProviderCheckbox({
  candidate,
  disabledReason,
  onToggle
}: {
  candidate: ProviderSelectionCandidateView;
  disabledReason: string | undefined;
  onToggle: (providerRef: ProviderRef, selected: boolean) => void;
}) {
  return <label className="job-list-option" title={disabledReason}>
    <input
      type="checkbox"
      checked={candidate.selected}
      disabled={disabledReason !== undefined}
      onChange={(event) => onToggle(candidate.providerRef, event.target.checked)}
    />
    <span>{candidate.label}{candidate.unadvertisedSelectionSuffix}</span>
  </label>;
}

function EditSelectionButton({ disabled, disabledReason, onClick }: { disabled: boolean; disabledReason: string | undefined; onClick: () => void }) {
  return <SymbolButton
    label="Edit provider selection"
    {...(disabledReason === undefined ? {} : { tooltip: disabledReason })}
    symbol="✎"
    className="secondary-button"
    disabled={disabled}
    busy={false}
    onClick={onClick}
  />;
}
