import type { ProviderRef } from "../../api/provider-ref";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { PreviewFacts } from "./PreviewFacts";
import type {
  JobProviderSelectionEditorView,
  JobProviderSelectionPanelModel,
  ProviderSelectionCandidateView
} from "./job-provider-selection-panel-model";

export type JobProviderSelectionPanelActions = Readonly<{
  onRead: () => void;
  onBeginEdit: () => void;
  onToggleProvider: (providerRef: ProviderRef, selected: boolean) => void;
  onClearDraft: () => void;
  onPreview: () => void;
  onCancelEdit: () => void;
  onConfirm: () => void;
}>;

export type JobProviderSelectionPanelProps = Readonly<{
  model: JobProviderSelectionPanelModel;
  actions: JobProviderSelectionPanelActions;
}>;

export function JobProviderSelectionPanel({ model, actions }: JobProviderSelectionPanelProps) {
  if (model.kind === "hidden") return null;
  const { context, readAction, currentSelection, failureMessage, editor, uncertainty } = model;
  return (
    <section className="workspace-panel" aria-label="Selected Analysis providers">
      <div className="job-list-controls">
        <div>
          <h3>Analysis providers</h3>
          <div id="job-provider-selection-scope">
            {context.kind === "identity-conflict"
              ? <p>Provider selection is unavailable because identity details conflict for <strong>{context.jobRef}</strong>.</p>
              : context.kind === "no-job"
                ? <p>{context.message}</p>
                : <PreviewFacts facts={[{
                  label: "Job",
                  value: <OpaqueIdentifier value={context.jobRef} label="Job reference" />
                }, ...(context.description === undefined ? [] : [{
                  label: "Description",
                  value: <span className="job-description">{context.description}</span>
                }])]} />}
          </div>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={readAction.state === "disabled"}
          aria-busy={readAction.state === "busy"}
          aria-describedby="job-provider-selection-scope"
          onClick={actions.onRead}
        >
          {readAction.label}
        </button>
      </div>
      {failureMessage === null ? null : <p role="alert">{failureMessage}</p>}
      <ProviderEditor
        editor={editor}
        actions={actions}
        currentSelection={currentSelection}
      />
      {uncertainty === null ? null : (
        <section className="job-lifecycle-group" aria-label="Unconfirmed provider selection">
          <h4>{uncertainty.heading}</h4>
          <p>{uncertainty.message}</p>
          {uncertainty.latestReadFailure === null ? null : (
            <p role="alert">Latest load failed: {uncertainty.latestReadFailure}</p>
          )}
          <p>Job: <strong>{uncertainty.jobRef}</strong>. Intended provider set:</p>
          {uncertainty.intendedProviders.length === 0 ? <p>Empty provider set.</p> : (
            <ul>{uncertainty.intendedProviders.map((provider) => <li key={provider.providerRef}>{provider.label}</li>)}</ul>
          )}
          {uncertainty.retainedContext === null ? null : (
            <PreviewFacts facts={[
              { label: "API origin", value: uncertainty.retainedContext.apiOrigin },
              { label: "Project", value: uncertainty.retainedContext.projectRef },
              { label: "Signed by", value: uncertainty.retainedContext.principalRef }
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
  actions,
  currentSelection
}: {
  editor: JobProviderSelectionEditorView;
  actions: JobProviderSelectionPanelActions;
  currentSelection: readonly { providerRef: ProviderRef; label: string }[] | null;
}) {
  if (editor.kind === "hidden" && (currentSelection === null || currentSelection.length === 0)) return null;

  const selectedProviders = currentSelection === null || currentSelection.length === 0 ? null : (
    <div className="preview-block">
      <span>Selected providers</span>
      <ul className="provider-directory-list">
        {currentSelection.map((provider) => <li key={provider.providerRef}>{provider.label}</li>)}
      </ul>
    </div>
  );

  switch (editor.kind) {
    case "hidden":
      return <div className="job-description-editor">{selectedProviders}</div>;
    case "edit":
      return <div className="job-description-editor">{selectedProviders}<div className="workflow-actions">
        <EditSelectionButton disabled={editor.disabled} onClick={actions.onBeginEdit} />
      </div></div>;
    case "draft":
      return <div className="job-description-editor">{selectedProviders}
        <h4>Providers for new work</h4>
        {editor.candidates.length === 0
          ? <p>Load the provider directory before choosing a provider.</p>
          : editor.candidates.map((candidate) => <ProviderCheckbox key={candidate.providerRef} candidate={candidate} onToggle={actions.onToggleProvider} />)}
        <div className="workflow-actions">
          <button type="button" className="secondary-button" disabled={editor.clearDisabled} onClick={actions.onClearDraft}>Clear all</button>
          <button type="button" className="primary-button" disabled={editor.reviewDisabled} onClick={actions.onPreview}>Review changes</button>
          <button type="button" className="secondary-button" onClick={actions.onCancelEdit}>Cancel editing</button>
        </div>
      </div>;
    case "preview":
      return <div className="job-description-editor">{selectedProviders}
        <div aria-label="Provider selection confirmation">
        <div className="job-lifecycle-group"><PreviewFacts facts={[
          { label: "Current", value: editor.currentText },
          { label: "Intended", value: editor.intendedText }
        ]} /></div>
        <div className="workflow-actions">
          <button type="button" className="primary-button" onClick={actions.onConfirm}>{editor.confirmation === "clear-all" ? "Confirm no providers" : "Confirm changes"}</button>
          <button type="button" className="secondary-button" onClick={actions.onCancelEdit}>Back to editing</button>
        </div>
        </div>
      </div>;
    case "preparing":
    case "running":
      return <div className="job-description-editor">{selectedProviders}<p role="status">{editor.message}</p></div>;
    case "preparation-failed":
      return <div className="job-description-editor">{selectedProviders}<p role="alert">{editor.message}</p><div className="workflow-actions">
        <button type="button" className="secondary-button" onClick={actions.onCancelEdit}>Return to confirmation</button>
      </div></div>;
    case "rejected":
    case "observed":
      return <div className="job-description-editor">{selectedProviders}<p role={editor.kind === "rejected" ? "alert" : "status"}>{editor.message}</p><div className="workflow-actions">
        <EditSelectionButton disabled={editor.editDisabled} onClick={actions.onBeginEdit} />
      </div></div>;
  }
}

function ProviderCheckbox({
  candidate,
  onToggle
}: {
  candidate: ProviderSelectionCandidateView;
  onToggle: (providerRef: ProviderRef, selected: boolean) => void;
}) {
  return <label className="job-list-option">
    <input
      type="checkbox"
      checked={candidate.selected}
      onChange={(event) => onToggle(candidate.providerRef, event.target.checked)}
    />
    <span>{candidate.label}{candidate.unadvertisedSelectionSuffix}</span>
  </label>;
}

function EditSelectionButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return <button type="button" className="secondary-button" disabled={disabled} onClick={onClick}>
    Edit provider selection
  </button>;
}
