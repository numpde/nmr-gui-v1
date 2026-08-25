import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { JOB_DESCRIPTION_HINT } from "./job-input-hints";
import { stateDisplay } from "./state-display";
import { StatusDisplay } from "../../ui/StatusDisplay";
import { PreviewFacts } from "./PreviewFacts";
import {
  formatTimestampForDisplay,
  RelativeTime
} from "../RelativeTime";
import type {
  JobDescriptionRecoveryView,
  SelectedJobDescriptionUpdateView,
  SelectedJobDetailsPanelModel,
  SelectedJobDetailsView
} from "./selected-job-details-panel-model";
import { useSelectedJobDescriptionEditor } from "./use-selected-job-description-editor";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";
import type { SelectedJobManualReadStatus } from "./workspace-view";
import type { WorkspaceOutcomeReporting } from "./workspace-view";

export type SelectedJobDetailsPanelActions = Readonly<{
  onSaveDescription: (description: string) => void;
  onCancelDescriptionPreparation: () => void;
  onPauseDescriptionRecovery: () => void;
  onResumeDescriptionRecovery: () => void;
  onDiscardDescriptionRecovery: () => void;
  onReadSpecification: () => void;
}>;

export type SelectedJobDetailsPanelBinding = Readonly<{
  model: SelectedJobDetailsPanelModel;
  actions: SelectedJobDetailsPanelActions;
}>;

export type SelectedJobDetailsPanelProps = SelectedJobDetailsPanelBinding & Readonly<{
  manualReadStatus: SelectedJobManualReadStatus;
  outcomeReporting: WorkspaceOutcomeReporting;
}>;

export function SelectedJobDetailsPanel({
  model,
  actions,
  manualReadStatus,
  outcomeReporting
}: SelectedJobDetailsPanelProps) {
  return (
    <>
      {model.unrelatedRecovery !== null ? (
        <JobDescriptionRecoveryPanel
          view={model.unrelatedRecovery}
          actions={actions}
        />
      ) : null}
      {model.selected === null ? (
        <section
          id="selected-job-details"
          className="selected-job-panel"
          aria-label="Selected Job details"
        >
          <h3>Selected job</h3>
          <p>No job selected.</p>
        </section>
      ) : (
        <SelectedJobDescriptionEditor
          key={model.selected.resourceKey}
          selected={model.selected}
          actions={actions}
          manualReadStatus={manualReadStatus}
          outcomeReporting={outcomeReporting}
        />
      )}
    </>
  );
}

function JobDescriptionRecoveryPanel({
  view,
  actions
}: Readonly<{
  view: JobDescriptionRecoveryView;
  actions: SelectedJobDetailsPanelActions;
}>) {
  return (
    <section className="selected-job-panel" aria-label="Description update recovery">
      <h3>Description update recovery</h3>
      <p role="status">{view.message}</p>
      <PreviewFacts facts={[
        { label: "Job", value: <OpaqueIdentifier value={view.jobRef} label="Job reference" /> },
        { label: "Project", value: view.projectRef },
        { label: "Principal", value: view.actorRef },
        { label: "API origin", value: view.apiOrigin }
      ]} />
      <div className="workflow-actions">
        <JobDescriptionRecoveryAction
          view={view}
          actions={actions}
        />
      </div>
    </section>
  );
}

function JobDescriptionRecoveryAction({
  view,
  onResume,
  actions
}: Readonly<{
  view: JobDescriptionRecoveryView | Extract<
    SelectedJobDescriptionUpdateView,
    { kind: "unconfirmed" | "not-tracked" }
  >;
  onResume?: () => void;
  actions: SelectedJobDetailsPanelActions;
}>) {
  return view.kind === "unconfirmed" ? (
    <button
      key="pause-description-recovery"
      type="button"
      className="secondary-button"
      onClick={actions.onPauseDescriptionRecovery}
    >
      Pause description recovery
    </button>
  ) : (
    <>
      <button
        key="resume-description-recovery"
        type="button"
        className="secondary-button"
        disabled={onResume === undefined}
        onClick={onResume}
      >
        Resume description recovery
      </button>
      <button
        key="discard-description-recovery"
        type="button"
        className="secondary-button"
        onClick={actions.onDiscardDescriptionRecovery}
      >
        Discard description recovery
      </button>
    </>
  );
}

function SelectedJobDescriptionEditor({
  selected,
  actions,
  manualReadStatus,
  outcomeReporting
}: Readonly<{
  selected: SelectedJobDetailsView;
  actions: SelectedJobDetailsPanelActions;
  manualReadStatus: SelectedJobManualReadStatus;
  outcomeReporting: WorkspaceOutcomeReporting;
}>) {
  const editor = useSelectedJobDescriptionEditor(selected, outcomeReporting);
  const update = selected.descriptionUpdate;
  const preparing = update.kind === "preparing";

  return (
    <section
      id="selected-job-details"
      className="selected-job-panel"
      aria-label="Selected Job details"
    >
      <h3>Selected job</h3>
      {selected.retained ? (
        <p className="message-warning" role="status">
          Showing details from the last successful refresh. Refresh jobs before
          acting on them.
        </p>
      ) : null}
      <div className="job-description-editor">
        <div className="preview-block">
          <textarea
            className="job-description-input"
            aria-label="Human description"
            value={editor.draft}
            readOnly={editor.busy}
            placeholder={JOB_DESCRIPTION_HINT}
            aria-describedby="job-description-status"
            onChange={(event) => editor.changeDraft(event.currentTarget.value)}
          />
        </div>
        {editor.remoteChanged ? (
          <p role="alert">
            The current description changed while you were editing. Your
            draft is preserved; reset it to use the newly loaded value.
          </p>
        ) : null}
        <div className="workflow-actions">
          <button
            type="button"
            className="primary-button"
            disabled={editor.saveDisabled}
            aria-busy={editor.busy}
            onClick={() => actions.onSaveDescription(editor.draft)}
          >
            {editor.saveLabel}
          </button>
          {editor.changed && !editor.busy ? (
            <button
              type="button"
              className="secondary-button"
              onClick={editor.resetDraft}
            >
              Reset draft
            </button>
          ) : null}
          {preparing ? (
            <button
              type="button"
              className="secondary-button"
              onClick={actions.onCancelDescriptionPreparation}
            >
              Cancel description preparation
            </button>
          ) : null}
          <span id="job-description-status" role="status">
            {editor.statusMessage}
          </span>
          {editor.recovery !== null ? (
            <JobDescriptionRecoveryAction
              view={editor.recovery}
              onResume={actions.onResumeDescriptionRecovery}
              actions={actions}
            />
          ) : null}
        </div>
      </div>
      <SpecificationView
        selected={selected}
        manualReadStatus={manualReadStatus}
        onRead={actions.onReadSpecification}
      />
      <PreviewFacts facts={[
        {
          label: "Reference",
          value: <OpaqueIdentifier value={selected.facts.jobRef} label="Job reference" />
        },
        {
          label: "State",
          value: <StatusDisplay {...stateDisplay(selected.facts.state)} />
        },
        {
          label: "Created",
          value: <>
            <RelativeTime timestamp={selected.facts.createdAt} /> ({
              formatTimestampForDisplay(selected.facts.createdAt)
            })
          </>
        },
        { label: "Project", value: selected.facts.projectRef },
        { label: "Analysis kind", value: selected.facts.analysisKindRef },
        { label: "Submitter", value: selected.facts.submitterRef },
        { label: "Operation", value: selected.facts.operationRef },
        {
          label: "Request fingerprint",
          value: <OpaqueIdentifier value={selected.facts.requestFingerprint} label="request fingerprint" />
        },
        {
          label: "Specification fingerprint",
          value: <OpaqueIdentifier value={selected.facts.specificationFingerprint} label="specification fingerprint" />
        }
      ]} />
    </section>
  );
}

function SpecificationView({
  selected,
  manualReadStatus,
  onRead
}: Readonly<{
  selected: SelectedJobDetailsView;
  manualReadStatus: SelectedJobManualReadStatus;
  onRead: () => void;
}>) {
  const readAction = selectedJobManualReadAction(manualReadStatus, {
    blocked: false,
    busy: false
  });
  switch (selected.specification.kind) {
    case "conflicted":
      return <p className="message-error" role="alert">
        {selected.specification.message}
      </p>;
    case "loaded":
      return <div className="preview-block">
        <textarea
          className="job-analysis-input"
          readOnly
          aria-label="Selected Job analysis input"
          value={selected.specification.specification}
        />
      </div>;
    case "error":
      return <div className="workflow-actions">
        <p className="message-error" role="alert">
          {selected.specification.message}
        </p>
        <button
          type="button"
          className="secondary-button"
          disabled={readAction.blocked}
          aria-busy={readAction.busy}
          onClick={onRead}
        >
          Try loading analysis input again
        </button>
      </div>;
    case "loading":
      return <p className="message-hint" role="status">
        {selected.specification.message}
      </p>;
  }
}
