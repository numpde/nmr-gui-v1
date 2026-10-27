import { PauseOperationIcon } from "../../ui/OperationInterruptionButton";
import { SymbolButton } from "../../ui/SymbolButton";
import { jobDescriptionRecoveryMessage } from "./selected-job-details-panel-model";
import { JobDescriptionEditor } from "./JobDescriptionEditor";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { stateDisplay } from "../../ui/state-display";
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
import { JOB_MESSAGES } from "./job-presentation";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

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
}>;

export function SelectedJobDetailsPanel({
  model,
  actions,
  manualReadStatus,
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
          <p>{JOB_MESSAGES.noSelection}</p>
        </section>
      ) : (
        <SelectedJobDescriptionEditor
          key={model.selected.resourceKey}
          selected={model.selected}
          actions={actions}
          manualReadStatus={manualReadStatus}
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
      <p>{jobDescriptionRecoveryMessage(view.kind)}</p>
      <PreviewFacts facts={[
        { label: RESOURCE_LABELS.job, value: <OpaqueIdentifier value={view.jobRef} label={REFERENCE_LABELS.job} /> },
        { label: RESOURCE_LABELS.project, value: view.projectRef },
        { label: METADATA_LABELS.principal, value: view.actorRef },
        { label: METADATA_LABELS.apiOrigin, value: view.apiOrigin }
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
    <SymbolButton
      label="Pause description recovery"
      symbol={<PauseOperationIcon />}
      key="pause-description-recovery"
      className="secondary-button"
      disabled={false}
      busy={false}
      onClick={actions.onPauseDescriptionRecovery}
    />
  ) : (
    <>
        <SymbolButton
          label="Resume description recovery"
          symbol="▶"
          key="resume-description-recovery"
          className="secondary-button"
          busy={false}
          {...(onResume === undefined ? { disabled: true } : { disabled: false, onClick: onResume })}
        />
        <SymbolButton
          label="Discard description recovery"
          symbol="×"
          key="discard-description-recovery"
          className="secondary-button"
          disabled={false}
          busy={false}
          onClick={actions.onDiscardDescriptionRecovery}
        />
    </>
  );
}

function SelectedJobDescriptionEditor({
  selected,
  actions,
  manualReadStatus,
}: Readonly<{
  selected: SelectedJobDetailsView;
  actions: SelectedJobDetailsPanelActions;
  manualReadStatus: SelectedJobManualReadStatus;
}>) {
  const editor = useSelectedJobDescriptionEditor(selected);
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
      <JobDescriptionEditor editor={editor} savedDescription={selected.currentDescription}
        statusId="job-description-status" onSave={actions.onSaveDescription}
        onCancelPreparation={preparing ? actions.onCancelDescriptionPreparation : undefined}>
        <div className="workflow-actions">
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
      </JobDescriptionEditor>
      <SpecificationView
        selected={selected}
        manualReadStatus={manualReadStatus}
        onRead={actions.onReadSpecification}
      />
      <PreviewFacts facts={[
        {
          label: METADATA_LABELS.reference,
          value: <OpaqueIdentifier value={selected.facts.jobRef} label={REFERENCE_LABELS.job} />
        },
        {
          label: METADATA_LABELS.state,
          value: <StatusDisplay {...stateDisplay(selected.facts.state)} />
        },
        {
          label: METADATA_LABELS.created,
          value: <>
            <RelativeTime timestamp={selected.facts.createdAt} /> ({
              formatTimestampForDisplay(selected.facts.createdAt)
            })
          </>
        },
        { label: RESOURCE_LABELS.project, value: selected.facts.projectRef },
        { label: RESOURCE_LABELS.analysisKind, value: selected.facts.analysisKindRef },
        { label: METADATA_LABELS.submitter, value: selected.facts.submitterRef },
        { label: METADATA_LABELS.operation, value: selected.facts.operationRef },
        {
          label: METADATA_LABELS.requestFingerprint,
          value: <OpaqueIdentifier value={selected.facts.requestFingerprint} label="request fingerprint" />
        },
        {
          label: METADATA_LABELS.specificationFingerprint,
          value: <OpaqueIdentifier value={selected.facts.specificationFingerprint} label={REFERENCE_LABELS.specificationHashValue} />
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
        <SymbolButton
          label="Try loading analysis input again"
          symbol="↻"
          className="secondary-button"
          disabled={readAction.blocked}
          aria-busy={readAction.busy}
          busy={false}
          onClick={onRead}
        />
      </div>;
    case "loading":
      return <p className="message-hint" role="status">
        {selected.specification.message}
      </p>;
  }
}
