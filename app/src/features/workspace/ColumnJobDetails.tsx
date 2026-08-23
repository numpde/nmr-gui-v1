/** Renders either the selected persisted Job or the current Job submission. */
import { useLayoutEffect, useRef, useState } from "react";

import type { JobCreatePanelProps } from "./JobCreatePanel";
import type { JobCancellationPanelProps } from "./JobCancellationPanel";
import { ColumnJobDeletion } from "./ColumnJobDeletion";
import {
  jobDeletionView,
  type JobDeletionBinding
} from "./job-deletion-view";
import {
  jobStateIsCancelled,
  type JobAdmissionState
} from "../../api/job-state";
import type { JobCreatePanelMode } from "./job-create-panel-model";
import type {
  JobDescriptionRecoveryView,
  SelectedJobDescriptionUpdateView,
  SelectedJobDetailsView
} from "./selected-job-details-panel-model";
import type {
  SelectedJobDetailsPanelActions,
  SelectedJobDetailsPanelBinding
} from "./SelectedJobDetailsPanel";
import { ColumnJobStateUpdate } from "./ColumnJobStateUpdate";
import { columnJobStateSentence } from "./column-job-state-display";
import type { JobStateUpdateBinding } from "./job-state-update-panel-model";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { ColumnJobCancellation } from "./ColumnJobCancellation";
import {
  ColumnStateIndicator,
  ColumnStateSymbol
} from "./ColumnStateIndicator";
import {
  JOB_ANALYSIS_INPUT_HINT,
  JOB_DESCRIPTION_HINT
} from "./job-input-hints";
import { RelativeTime } from "../RelativeTime";
import { AdmittedButton } from "../../ui/AdmittedButton";
import { StableButtonLabel } from "../../ui/StableButtonLabel";
import type { JobProviderSelectionPanelActions } from "./JobProviderSelectionPanel";
import type { ColumnJobProviderSelection } from "./column-job-provider-selection";
import type { JobProviderSelectionEditActions } from "./job-panel-bindings";
import type { SelectedJob } from "./selected-job-state";
import { useSelectedJobDescriptionEditor } from "./use-selected-job-description-editor";
import type { SelectedJobManualReadStatus } from "./workspace-view";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";

export type ColumnJobDetailsTarget = "job-create" | "selected-job";

export function ColumnJobDetails({
  target,
  jobCreate,
  selectedJob,
  selectedJobIsCurrent,
  selectedJobInputIsLoading,
  manualReadStatus,
  providerSelection,
  providerSelectionActions,
  providerSelectionEditActions,
  stateUpdate,
  retainedDesiredState,
  blockedDeletionCandidate,
  cancellation,
  deletion
}: Readonly<{
  target: ColumnJobDetailsTarget;
  jobCreate: JobCreatePanelProps;
  selectedJob: SelectedJobDetailsPanelBinding;
  selectedJobIsCurrent: boolean;
  selectedJobInputIsLoading: boolean;
  manualReadStatus: SelectedJobManualReadStatus;
  providerSelection: ColumnJobProviderSelection;
  providerSelectionActions: JobProviderSelectionPanelActions;
  providerSelectionEditActions: JobProviderSelectionEditActions;
  stateUpdate: JobStateUpdateBinding;
  retainedDesiredState?: JobAdmissionState;
  blockedDeletionCandidate?: SelectedJob;
  cancellation: JobCancellationPanelProps;
  deletion: JobDeletionBinding;
}>) {
  const selected = selectedJobIsCurrent ? selectedJob.model.selected : null;
  const unrelatedRecovery = selectedJob.model.unrelatedRecovery;
  const cancellationVisible = cancellation.model.cancellation.kind !== "idle";
  const stateUpdateModel = stateUpdate.model;
  const showSelectedAction = target === "selected-job" && selectedJobIsCurrent;
  const deletionCandidate = showSelectedAction &&
      deletion.candidate !== undefined &&
      jobStateIsCancelled(deletion.candidate.snapshot.state)
    ? deletion.candidate
    : undefined;
  const deletionModel = jobDeletionView(
    deletion.state,
    deletionCandidate
  );
  const visibleStateUpdate = stateUpdateModel.kind === "hidden" ||
    (stateUpdateModel.kind === "action" && !showSelectedAction)
    ? null
    : stateUpdateModel;
  return (
    <div className="column-workspace__content" data-horizontal-pan-background>
      {target === "job-create" ? (
        <JobCreateDetails
          model={jobCreate.model}
          actions={jobCreate.actions}
        />
      ) : (
        <>
          {unrelatedRecovery === null ? null : (
            <JobDescriptionRecovery
              recovery={unrelatedRecovery}
              actions={selectedJob.actions}
            />
          )}
          {selected === null && unrelatedRecovery === null &&
            !cancellationVisible && deletionModel.kind === "hidden" &&
            visibleStateUpdate === null ? (
            <ColumnStateIndicator kind="unknown" label="Job details unknown." />
          ) : (
            selected === null ? null : (
              <SelectedJobDetails
                selected={selected}
                inputIsLoading={selectedJobInputIsLoading}
                manualReadStatus={manualReadStatus}
                actions={selectedJob.actions}
                providerSelection={providerSelection}
                providerSelectionActions={providerSelectionActions}
                providerSelectionEditActions={providerSelectionEditActions}
              />
            )
          )}
        </>
      )}
      {visibleStateUpdate === null && retainedDesiredState === undefined ? null : (
        <ColumnJobStateUpdate
          model={visibleStateUpdate ?? { kind: "hidden" }}
          actions={stateUpdate.actions}
          manualReadStatus={manualReadStatus}
          {...(retainedDesiredState === undefined
            ? {}
            : { retainedDesiredState })}
        />
      )}
      <ColumnJobCancellation
        model={cancellation.model}
        actions={cancellation.actions}
        showSelectedAction={showSelectedAction}
      />
      <ColumnJobDeletion
        model={deletionModel}
        actions={deletion.actions}
        {...(blockedDeletionCandidate === undefined
          ? {}
          : { blockedCandidate: blockedDeletionCandidate })}
      />
    </div>
  );
}

function JobCreateDetails({
  model,
  actions
}: JobCreatePanelProps) {
  if (model.mode.kind === "committed") {
    const failed = model.mode.jobRead.status === "failed";
    return <ColumnStateIndicator
      kind={failed ? "unknown" : "loading"}
      label={failed ? model.mode.jobRead.message : "Loading Job details."}
    />;
  }
  const editingIssue = model.mode.kind === "editing"
    ? model.mode.issue
    : undefined;
  const issueTarget = editingIssue?.target;
  const issueMessage = editingIssue?.target === "analysis-input" &&
      editingIssue.reason === "empty"
    ? undefined
    : editingIssue?.message;
  return (
    <>
      <article className="column-workspace__item column-job-create__field-card">
        <div className="column-workspace__field">
          <textarea
            className="column-workspace__plain-textarea column-job-create__description"
            aria-label="Job description"
            aria-invalid={issueTarget === "description" || undefined}
            aria-describedby={issueTarget === "description"
              ? "column-job-create-input-issue"
              : undefined}
            placeholder={JOB_DESCRIPTION_HINT}
            value={model.draft.description}
            readOnly={model.draft.locked}
            onChange={(event) => actions.onDescriptionChange(
              event.currentTarget.value
            )}
          />
          {issueTarget === "description"
            ? <span id="column-job-create-input-issue" role="alert">{
                editingIssue?.message
              }</span>
            : null}
        </div>
        <dl className="column-workspace__facts column-job-details__facts">
          <JobFact
            label="Project"
            value={model.draft.displayedProjectRef}
            identifierLabel="Project reference"
          />
          <JobFact
            label="Analysis"
            value={model.draft.analysisKindRef}
            identifierLabel="Analysis kind reference"
          />
          <JobFact
            label="Operation"
            value={model.draft.operationRef}
            identifierLabel="Operation reference"
          />
        </dl>
      </article>
      <div className="column-workspace__item column-job-create__field-card">
        <div className="column-workspace__field">
          <textarea
            className="column-workspace__plain-textarea column-job-create__analysis-input"
            aria-label="Analysis input"
            aria-invalid={issueTarget === "analysis-input" || undefined}
            aria-describedby={issueTarget === "analysis-input" &&
                issueMessage !== undefined
              ? "column-job-create-input-issue"
              : undefined}
            placeholder={JOB_ANALYSIS_INPUT_HINT}
            value={model.draft.specification}
            readOnly={model.draft.locked}
            onChange={(event) => actions.onSpecificationChange(
              event.currentTarget.value
            )}
          />
          {issueTarget === "analysis-input" && issueMessage !== undefined
            ? <span id="column-job-create-input-issue" role="alert">{
                issueMessage
              }</span>
            : null}
        </div>
      </div>
      <JobCreateActions
        mode={model.mode}
        actions={actions}
      />
    </>
  );
}

function JobCreateActions({
  mode,
  actions
}: Readonly<{
  mode: JobCreatePanelMode;
  actions: JobCreatePanelProps["actions"];
}>) {
  switch (mode.kind) {
    case "editing":
      return <div className="column-workspace__actions">
        <AdmittedButton
          blocked={mode.start.status === "blocked"}
          aria-describedby={mode.start.status === "ready"
            ? undefined
            : "column-job-create-admission-status"}
          onClick={actions.onSubmit}
        >Create job</AdmittedButton>
        {mode.start.status === "ready"
          ? null
          : <span
              className="column-workspace__state-label"
              id="column-job-create-admission-status"
            >{mode.start.message}</span>}
        {mode.issue === undefined || mode.issue.target !== undefined
          ? null
          : <span id="column-job-create-input-issue" role="alert">{
              mode.issue.message
            }</span>}
      </div>;
    case "signing":
      return <div className="column-workspace__actions">
        <button type="button" disabled aria-busy="true">
          {mode.busyCommand}
        </button>
        <button type="button" onClick={actions.onCancelPreparation}>
          {mode.cancelPreparationLabel}
        </button>
        <span role="status">{mode.statusMessage}</span>
      </div>;
    case "awaiting-confirmation":
      return <div className="column-workspace__actions">
        <button type="button" disabled aria-busy="true">
          {mode.busyCommand}
        </button>
        <button type="button" onClick={actions.onStopWaiting}>
          Stop waiting
        </button>
        <span role="status">{mode.statusMessage}</span>
      </div>;
    case "unconfirmed":
      return <div className="column-workspace__actions">
        <AdmittedButton
          blocked={!mode.recovery.canRetrySubmission}
          aria-describedby={mode.recovery.retryBlockedMessage === undefined
            ? undefined
            : "column-job-create-retry-status"}
          onClick={actions.onRetrySameSubmission}
        >Retry same submission</AdmittedButton>
        <span role="status">{mode.recovery.outcomeMessage}</span>
        {mode.recovery.retryBlockedMessage === undefined ? null : (
          <span
            className="column-workspace__state-label"
            id="column-job-create-retry-status"
          >{mode.recovery.retryBlockedMessage}</span>
        )}
      </div>;
    case "rejected":
      return <div className="column-workspace__actions">
        <AdmittedButton
          blocked={!mode.retryAllowed}
          aria-describedby={mode.retryBlockedMessage === undefined
            ? undefined
            : "column-job-create-retry-status"}
          onClick={actions.onRetrySameSubmission}
        >Try same submission again</AdmittedButton>
        <span role="status">{mode.outcomeMessage}</span>
        {mode.retryBlockedMessage === undefined ? null : (
          <span
            className="column-workspace__state-label"
            id="column-job-create-retry-status"
          >{mode.retryBlockedMessage}</span>
        )}
      </div>;
    case "committed":
      return null;
  }
}

function SelectedJobDetails({
  selected,
  inputIsLoading,
  manualReadStatus,
  actions,
  providerSelection,
  providerSelectionActions,
  providerSelectionEditActions
}: Readonly<{
  selected: SelectedJobDetailsView;
  inputIsLoading: boolean;
  manualReadStatus: SelectedJobManualReadStatus;
  actions: SelectedJobDetailsPanelActions;
  providerSelection: ColumnJobProviderSelection;
  providerSelectionActions: JobProviderSelectionPanelActions;
  providerSelectionEditActions: JobProviderSelectionEditActions;
}>) {
  return (
    <>
      <article className="column-workspace__item column-job-details__selected-card">
        <ColumnJobDescriptionEditor
          key={`description:${selected.resourceKey}`}
          selected={selected}
          actions={actions}
        />
        <dl className="column-workspace__facts column-job-details__facts column-job-details__selected-facts">
          <JobFact
            label="State"
            value={columnJobStateSentence(selected.facts.state)}
          />
          <JobFact label="Analysis" value={selected.facts.analysisKindRef} identifierLabel="Analysis kind reference" />
          <JobFact
            label="Reference"
            value={selected.facts.jobRef}
            identifierLabel="Job reference"
          />
          <dt>Created</dt>
          <dd><RelativeTime timestamp={selected.facts.createdAt} /></dd>
        </dl>
        <AdditionalJobDetails
          key={selected.resourceKey}
          facts={selected.facts}
        />
      </article>
      <section
        className="column-workspace__item"
        aria-label="Analysis input"
      >
        <SelectedJobSpecification
          selected={selected}
          inputIsLoading={inputIsLoading}
          manualReadStatus={manualReadStatus}
          actions={actions}
        />
      </section>
      <JobProviderSelection
        selection={providerSelection}
        manualReadStatus={manualReadStatus}
        actions={providerSelectionActions}
        editActions={providerSelectionEditActions}
      />
    </>
  );
}

function ColumnJobDescriptionEditor({
  selected,
  actions
}: Readonly<{
  selected: SelectedJobDetailsView;
  actions: SelectedJobDetailsPanelActions;
}>) {
  const editor = useSelectedJobDescriptionEditor(selected);
  return (
    <div className="column-job-description-editor">
      <textarea
        className="column-workspace__plain-textarea column-job-description-editor__input"
        aria-label="Job description"
        aria-describedby="column-job-description-status"
        placeholder={JOB_DESCRIPTION_HINT}
        value={editor.draft}
        readOnly={editor.busy}
        onChange={(event) => editor.changeDraft(event.currentTarget.value)}
      />
      {editor.remoteChanged ? (
        <span role="alert">
          The current description changed while you were editing. Your draft
          is preserved; reset it to use the newly loaded value.
        </span>
      ) : null}
      <div className="column-workspace__actions column-job-description-editor__actions">
        <button
          type="button"
          disabled={editor.saveDisabled}
          aria-busy={editor.busy}
          onClick={() => actions.onSaveDescription(editor.draft)}
        >
          <StableButtonLabel alternatives={[
            editor.saveLabel === "Save description"
              ? "Retry same description"
              : "Save description"
          ]}>{editor.saveLabel}</StableButtonLabel>
        </button>
        <button
          type="button"
          disabled={selected.descriptionUpdate.kind === "preparing"
            ? false
            : !editor.changed || editor.busy}
          onClick={selected.descriptionUpdate.kind === "preparing"
            ? actions.onCancelDescriptionPreparation
            : editor.resetDraft}
        >
          <StableButtonLabel alternatives={[
            selected.descriptionUpdate.kind === "preparing"
              ? "Reset"
              : "Cancel preparation"
          ]}>
            {selected.descriptionUpdate.kind === "preparing"
              ? "Cancel preparation"
              : "Reset"}
          </StableButtonLabel>
        </button>
      </div>
      <span
        id="column-job-description-status"
        className="column-workspace__state-label"
        aria-live="polite"
        aria-atomic="true"
      >{editor.statusMessage}</span>
      <SelectedJobDescriptionUpdate
        update={selected.descriptionUpdate}
        statusMessage={editor.statusMessage}
        actions={actions}
      />
    </div>
  );
}

function JobProviderSelection({
  selection,
  manualReadStatus,
  actions,
  editActions
}: Readonly<{
  selection: ColumnJobProviderSelection;
  manualReadStatus: SelectedJobManualReadStatus;
  actions: JobProviderSelectionPanelActions;
  editActions: JobProviderSelectionEditActions;
}>) {
  if (!selection.visible) return null;
  const state = selection.state;
  const summary = providerSelectionSummary(state);
  const loadAction = selectedJobManualReadAction(
    state.kind === "unconfirmed" && !state.canLoad
      ? "unavailable"
      : manualReadStatus,
    {
      blocked: state.kind === "unknown"
        ? state.loading
        : state.kind === "unconfirmed" && !state.canLoad,
      busy: state.kind === "unknown" && state.loading
    }
  );
  return (
    <section
      className="column-workspace__item column-job-providers"
      aria-label="Job providers"
    >
      <strong>Providers</strong>
      <div
        className="column-job-providers__summary"
        aria-live="polite"
        title={summary}
      >
        {state.kind === "unknown" ? (
          <ColumnStateSymbol
            kind={state.loading ? "loading" : "unknown"}
            label={summary}
          />
        ) : (
          <span>{summary}</span>
        )}
      </div>
      <div className="column-workspace__actions column-job-providers__actions">
        {state.kind === "unknown" || state.kind === "unconfirmed" ? (
          <button
            type="button"
            disabled={loadAction.blocked}
            aria-busy={loadAction.busy}
            onClick={actions.onRead}
          >Load</button>
        ) : state.kind === "ready" ? (
          <button
            type="button"
            disabled={state.editDisabled}
            onClick={actions.onBeginEdit}
          >Edit</button>
        ) : state.kind === "saving" ? (
          <>
            <button type="button" disabled aria-busy="true">Save</button>
            <button type="button" disabled>Cancel</button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={state.saveDisabled}
              onClick={editActions.onApplyEdit}
            >Save</button>
            <button type="button" onClick={editActions.onDiscardEdit}>Cancel</button>
          </>
        )}
      </div>
    </section>
  );
}

function providerSelectionSummary(
  state: ColumnJobProviderSelection["state"]
): string {
  switch (state.kind) {
    case "unknown":
    case "unconfirmed":
      return state.message;
    case "editing":
      return providerStatus(providerDelta(state), state.message);
    case "ready":
      return providerStatus(providerCount(state.selectedCount), state.message);
    case "saving":
      return `${providerCount(state.selectedCount)} · ${state.message}`;
  }
}

function providerStatus(summary: string, message: string | null): string {
  return message === null ? summary : `${summary} · ${message}`;
}

function providerCount(count: number): string {
  return `${count} ${count === 1 ? "provider" : "providers"} selected`;
}

function providerDelta(
  state: Extract<ColumnJobProviderSelection["state"], { kind: "editing" }>
): string {
  const changes = [
    state.addedCount === 0 ? null : `${state.addedCount} added`,
    state.removedCount === 0 ? null : `${state.removedCount} removed`
  ].filter((value): value is string => value !== null);
  return `${providerCount(state.selectedCount)}${
    changes.length === 0 ? " · no changes" : ` · ${changes.join(" · ")}`
  }`;
}

function AdditionalJobDetails({
  facts
}: Readonly<{ facts: SelectedJobDetailsView["facts"] }>) {
  const [revealed, setRevealed] = useState(false);
  const revealedRegion = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (revealed) revealedRegion.current?.focus();
  }, [revealed]);

  if (!revealed) {
    return <button
      type="button"
      className="column-job-details__reveal column-workspace__symbol-action"
      aria-label="Additional Job details"
      onClick={() => setRevealed(true)}
    ><span aria-hidden="true">…</span></button>;
  }
  return <section
    ref={revealedRegion}
    className="column-job-details__secondary-facts"
    aria-label="Additional Job details"
    tabIndex={-1}
  >
    <dl className="column-workspace__facts column-job-details__facts column-job-details__selected-facts">
      <JobFact label="Project" value={facts.projectRef} identifierLabel="Project reference" />
      <JobFact label="Submitter" value={facts.submitterRef} identifierLabel="Submitter reference" />
      <JobFact label="Operation" value={facts.operationRef} identifierLabel="Operation reference" />
      <JobFact
        label="Request fingerprint"
        value={facts.requestFingerprint}
        identifierLabel="Request fingerprint"
      />
      <JobFact
        label="Input fingerprint"
        value={facts.specificationFingerprint}
        identifierLabel="Specification fingerprint"
      />
    </dl>
  </section>;
}

function SelectedJobSpecification({
  selected,
  inputIsLoading,
  manualReadStatus,
  actions
}: Readonly<{
  selected: SelectedJobDetailsView;
  inputIsLoading: boolean;
  manualReadStatus: SelectedJobManualReadStatus;
  actions: SelectedJobDetailsPanelActions;
}>) {
  const readAction = selectedJobManualReadAction(manualReadStatus, {
    blocked: false,
    busy: false
  });
  switch (selected.specification.kind) {
    case "loaded":
      return <pre className="column-job-details__specification">{
        selected.specification.specification
      }</pre>;
    case "conflicted":
      return <p role="alert">{selected.specification.message}</p>;
    case "error":
      return <div className="column-workspace__actions">
        <p role="alert">{selected.specification.message}</p>
        <button
          className="column-workspace__symbol-action"
          type="button"
          aria-label="Retry loading analysis input"
          disabled={readAction.blocked}
          aria-busy={readAction.busy}
          onClick={actions.onReadSpecification}
        ><span aria-hidden="true">↻</span></button>
      </div>;
    case "loading":
      return <ColumnStateIndicator
        kind={inputIsLoading ? "loading" : "unknown"}
        label={inputIsLoading
          ? selected.specification.message
          : "Analysis input unknown."}
      />;
  }
}

function JobDescriptionRecovery({
  recovery,
  actions
}: Readonly<{
  recovery: JobDescriptionRecoveryView;
  actions: SelectedJobDetailsPanelActions;
}>) {
  return (
    <article className="column-workspace__item">
      <strong>Description recovery</strong>
      <span role="status">{recovery.message}</span>
      <dl className="column-workspace__facts column-job-details__facts">
        <JobFact label="Job" value={recovery.jobRef} identifierLabel="Job reference" />
        <JobFact label="Project" value={recovery.projectRef} identifierLabel="Project reference" />
        <JobFact label="Principal" value={recovery.actorRef} identifierLabel="Principal reference" />
        <JobFact label="API origin" value={recovery.apiOrigin} />
      </dl>
      <JobRecoveryActions recovery={recovery} actions={actions} />
    </article>
  );
}

function SelectedJobDescriptionUpdate({
  update,
  statusMessage,
  actions
}: Readonly<{
  update: SelectedJobDescriptionUpdateView;
  statusMessage: string;
  actions: SelectedJobDetailsPanelActions;
}>) {
  switch (update.kind) {
    case "none":
    case "saved":
    case "preparing":
    case "running":
      return null;
    case "observed":
    case "invalid":
      return statusMessage === ""
        ? null
        : <span aria-hidden="true">{statusMessage}</span>;
    case "unconfirmed":
    case "not-tracked":
      return <div className="column-workspace__actions">
        <span aria-hidden="true">{statusMessage}</span>
        <JobRecoveryActions recovery={update} actions={actions} />
      </div>;
  }
}

function JobRecoveryActions({
  recovery,
  actions
}: Readonly<{
  recovery: JobDescriptionRecoveryView | Extract<
    SelectedJobDescriptionUpdateView,
    { kind: "unconfirmed" | "not-tracked" }
  >;
  actions: SelectedJobDetailsPanelActions;
}>) {
  return recovery.kind === "unconfirmed" ? (
    <button type="button" onClick={actions.onPauseDescriptionRecovery}>
      Pause recovery
    </button>
  ) : (
    <>
      <button type="button" onClick={actions.onResumeDescriptionRecovery}>
        Resume recovery
      </button>
      <button type="button" onClick={actions.onDiscardDescriptionRecovery}>
        Discard recovery
      </button>
    </>
  );
}

function JobFact({
  label,
  value,
  identifierLabel
}: Readonly<{
  label: string;
  value: string | null;
  identifierLabel?: string;
}>) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {value === null ? "—" : identifierLabel !== undefined ? (
          <ColumnOpaqueIdentifier value={value} label={identifierLabel} />
        ) : value}
      </dd>
    </>
  );
}
