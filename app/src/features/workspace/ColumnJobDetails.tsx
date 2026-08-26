/** Renders either the selected persisted Job or the current Job submission. */
import type { ReactNode } from "react";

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
import type { JobCreateStartBlockReason } from "./job-create-start-admission";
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
import { JobSummaryFacts } from "../job-details/JobSummaryFacts";
import { ReadOnlyJobInput } from "../job-details/ReadOnlyJobInput";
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
import { AdmittedButton } from "../../ui/AdmittedButton";
import { ColumnSymbolButton } from "./ColumnSymbolButton";
import { ColumnOneWayDisclosure } from "./ColumnOneWayDisclosure";
import type { JobProviderSelectionPanelActions } from "./JobProviderSelectionPanel";
import type { ColumnJobProviderSelection } from "./column-job-provider-selection";
import type { JobProviderSelectionEditActions } from "./job-panel-bindings";
import type { SelectedJob } from "./selected-job-state";
import {
  useSelectedJobDescriptionEditor,
  type SelectedJobDescriptionEditor
} from "./use-selected-job-description-editor";
import type { SelectedJobManualReadStatus } from "./workspace-view";
import type { WorkspaceOutcomeReporting } from "./workspace-view";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";
import { ColumnArmedSymbolButton } from "./ColumnArmedSymbolButton";
import { ColumnDeleteIcon } from "./ColumnDeleteIcon";
import {
  analysisIdentityColor,
  type IdentityColorStyle
} from "../../ui/identity-color";

export type ColumnJobDetailsTarget = "job-create" | "selected-job";

export function ColumnJobDetails({
  target,
  identityColorKey,
  jobCreate,
  selectedJob,
  selectedJobIsCurrent,
  selectedJobInputIsLoading,
  manualReadStatus,
  outcomeReporting,
  providerSelection,
  providerSelectionActions,
  providerSelectionEditActions,
  stateUpdate,
  retainedDesiredState,
  blockedDeletionCandidate,
  cancellation,
  deletion,
  newFromSelected,
  onDiscardDraft
}: Readonly<{
  target: ColumnJobDetailsTarget;
  identityColorKey: number;
  jobCreate: JobCreatePanelProps;
  selectedJob: SelectedJobDetailsPanelBinding;
  selectedJobIsCurrent: boolean;
  selectedJobInputIsLoading: boolean;
  manualReadStatus: SelectedJobManualReadStatus;
  outcomeReporting: WorkspaceOutcomeReporting;
  providerSelection: ColumnJobProviderSelection;
  providerSelectionActions: JobProviderSelectionPanelActions;
  providerSelectionEditActions: JobProviderSelectionEditActions;
  stateUpdate: JobStateUpdateBinding;
  retainedDesiredState?: JobAdmissionState;
  blockedDeletionCandidate?: SelectedJob;
  cancellation: JobCancellationPanelProps;
  deletion: JobDeletionBinding;
  newFromSelected: Readonly<{
    disabled: boolean;
    onStart: () => void;
  }>;
  onDiscardDraft?: () => void;
}>) {
  const selected = selectedJobIsCurrent ? selectedJob.model.selected : null;
  const unrelatedRecovery = selectedJob.model.unrelatedRecovery;
  const cancellationVisible =
    cancellation.model.cancellation.kind !== "idle" &&
    cancellation.model.cancellation.kind !== "committed";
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
  const stateUpdateControl =
    visibleStateUpdate === null && retainedDesiredState === undefined
      ? null
      : <ColumnJobStateUpdate
          model={visibleStateUpdate ?? { kind: "hidden" }}
          actions={stateUpdate.actions}
          manualReadStatus={manualReadStatus}
          {...(retainedDesiredState === undefined
            ? {}
            : { retainedDesiredState })}
        />;
  const cancellationControl = <ColumnJobCancellation
    model={cancellation.model}
    actions={cancellation.actions}
    showSelectedAction={showSelectedAction}
  />;
  const deletionControl = <ColumnJobDeletion
    model={deletionModel}
    actions={deletion.actions}
    {...(blockedDeletionCandidate === undefined
      ? {}
      : { blockedCandidate: blockedDeletionCandidate })}
  />;
  const routineStateAction = visibleStateUpdate === null ||
    visibleStateUpdate.kind === "action" ||
    visibleStateUpdate.kind === "preparing" ||
    visibleStateUpdate.kind === "running";
  const routineCancellationAction =
    cancellation.model.cancellation.kind === "idle" &&
    (cancellation.model.selectedAction.kind === "begin" ||
      cancellation.model.selectedAction.kind === "empty" ||
      cancellation.model.selectedAction.kind === "hidden");
  const routineDeletionAction = deletionModel.kind === "hidden" ||
    deletionModel.kind === "delete";
  const hasRoutineAction = visibleStateUpdate?.kind === "action" ||
    visibleStateUpdate?.kind === "preparing" ||
    visibleStateUpdate?.kind === "running" ||
    cancellation.model.selectedAction.kind === "begin" ||
    deletionModel.kind === "delete";
  const routineLifecycleActions = showSelectedAction &&
    retainedDesiredState === undefined &&
    blockedDeletionCandidate === undefined &&
    routineStateAction &&
    routineCancellationAction &&
    routineDeletionAction &&
    hasRoutineAction;
  const lifecycleActions = <>
    {stateUpdateControl}
    {cancellationControl}
    {deletionControl}
  </>;
  return (
    <div className="column-workspace__content" data-horizontal-pan-background>
      {target === "job-create" ? (
        <JobCreateDetails
          model={jobCreate.model}
          actions={jobCreate.actions}
          {...(onDiscardDraft === undefined ? {} : { onDiscardDraft })}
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
            !cancellationVisible &&
            (deletionModel.kind === "hidden" ||
              deletionModel.kind === "committed") &&
            visibleStateUpdate === null ? (
            <ColumnStateIndicator kind="unknown" label="Job details unknown." />
          ) : (
            selected === null ? null : (
              <SelectedJobDetails
                key={selected.resourceKey}
                selected={selected}
                identityColorKey={identityColorKey}
                inputIsLoading={selectedJobInputIsLoading}
                manualReadStatus={manualReadStatus}
                outcomeReporting={outcomeReporting}
                actions={selectedJob.actions}
                providerSelection={providerSelection}
                providerSelectionActions={providerSelectionActions}
                providerSelectionEditActions={providerSelectionEditActions}
                newFromSelected={newFromSelected}
                lifecycleActions={lifecycleActions}
                routineLifecycleActions={routineLifecycleActions}
              />
            )
          )}
        </>
      )}
      {target === "selected-job" && selected !== null ? null : (
        <ColumnJobActions routine={routineLifecycleActions}>
          {lifecycleActions}
        </ColumnJobActions>
      )}
    </div>
  );
}

function JobCreateDetails({
  model,
  actions,
  onDiscardDraft
}: JobCreatePanelProps & Readonly<{ onDiscardDraft?: () => void }>) {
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
    <ColumnJobDetailsLayout
      lifecycle="draft"
      description={(
        <div className="column-workspace__field">
          <ColumnJobDescriptionInput
            value={model.draft.description}
            readOnly={model.draft.locked}
            invalid={issueTarget === "description"}
            describedBy={issueTarget === "description"
              ? "column-job-create-input-issue"
              : undefined}
            onChange={actions.onDescriptionChange}
          />
          {issueTarget === "description"
            ? <span id="column-job-create-input-issue" role="alert">{
                editingIssue?.message
              }</span>
            : null}
        </div>
      )}
      facts={(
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
      )}
      analysisInput={(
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
      )}
      afterAnalysisInput={<JobCreateActions
        mode={model.mode}
        actions={actions}
        {...(onDiscardDraft === undefined ? {} : { onDiscardDraft })}
      />}
    />
  );
}

function JobCreateActions({
  mode,
  actions,
  onDiscardDraft
}: Readonly<{
  mode: JobCreatePanelMode;
  actions: JobCreatePanelProps["actions"];
  onDiscardDraft?: () => void;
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
        {onDiscardDraft === undefined ? null : (
          <ColumnArmedSymbolButton
            label="Discard draft"
            confirmationLabel="Discard draft?"
            symbol={<ColumnDeleteIcon />}
            onConfirm={onDiscardDraft}
          />
        )}
        {mode.start.status === "ready"
          ? null
          : <span
              className="column-workspace__state-label"
              id="column-job-create-admission-status"
            >{columnJobCreateBlockedMessage(mode.start.reason)}</span>}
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
        {onDiscardDraft === undefined ? null : (
          <ColumnArmedSymbolButton
            label="Discard draft"
            confirmationLabel="Discard draft?"
            symbol={<ColumnDeleteIcon />}
            onConfirm={onDiscardDraft}
          />
        )}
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

function columnJobCreateBlockedMessage(
  reason: JobCreateStartBlockReason
): string {
  switch (reason) {
    case "credential-import":
      return "Finish or cancel adding the user first.";
    case "credential-required":
      return "Add or select a user. Signed requests also require an HTTPS API address.";
    case "project-loading":
      return "Wait for projects to finish loading.";
    case "project-required":
      return "Select a project first.";
    case "analysis-kind-required":
      return "Select an analysis first.";
    case "workflow-unavailable":
      return "A job submission is already in progress.";
  }
}

function SelectedJobDetails({
  selected,
  identityColorKey,
  inputIsLoading,
  manualReadStatus,
  outcomeReporting,
  actions,
  providerSelection,
  providerSelectionActions,
  providerSelectionEditActions,
  newFromSelected,
  lifecycleActions,
  routineLifecycleActions
}: Readonly<{
  selected: SelectedJobDetailsView;
  identityColorKey: number;
  inputIsLoading: boolean;
  manualReadStatus: SelectedJobManualReadStatus;
  outcomeReporting: WorkspaceOutcomeReporting;
  actions: SelectedJobDetailsPanelActions;
  providerSelection: ColumnJobProviderSelection;
  providerSelectionActions: JobProviderSelectionPanelActions;
  providerSelectionEditActions: JobProviderSelectionEditActions;
  newFromSelected: Readonly<{
    disabled: boolean;
    onStart: () => void;
  }>;
  lifecycleActions: ReactNode;
  routineLifecycleActions: boolean;
}>) {
  const descriptionEditor = useSelectedJobDescriptionEditor(
    selected,
    outcomeReporting
  );
  const newFromSelectedDisabled = newFromSelected.disabled ||
    descriptionEditor.changed;
  const jobAnalysisColor = analysisIdentityColor(
    selected.facts.analysisKindRef,
    identityColorKey
  );
  return (
    <>
      <ColumnJobDetailsLayout
        lifecycle="persisted"
        jobAnalysisColor={jobAnalysisColor}
        description={(
          <ColumnJobDescriptionEditor
            selected={selected}
            editor={descriptionEditor}
            actions={actions}
          />
        )}
        facts={(
          <>
            <JobSummaryFacts
              facts={selected.facts}
              className="column-workspace__facts column-job-details__facts column-job-details__selected-facts"
            />
            <AdditionalJobDetails
              facts={selected.facts}
            />
          </>
        )}
        analysisInput={(
          <SelectedJobSpecification
            selected={selected}
            inputIsLoading={inputIsLoading}
            manualReadStatus={manualReadStatus}
            actions={actions}
          />
        )}
        afterAnalysisInput={(
          <JobProviderSelection
            selection={providerSelection}
            jobAnalysisColor={jobAnalysisColor}
            manualReadStatus={manualReadStatus}
            actions={providerSelectionActions}
            editActions={providerSelectionEditActions}
          />
        )}
      />
      <ColumnJobActions routine={routineLifecycleActions}>
        <div className="column-workspace__actions">
          <ColumnSymbolButton
            label="New from this"
            symbol={<NewJobFromSelectedIcon />}
            {...(newFromSelectedDisabled
              ? { busy: false, disabled: true }
              : {
                  busy: false,
                  disabled: false,
                  onClick: newFromSelected.onStart
                })}
          />
        </div>
        {lifecycleActions}
      </ColumnJobActions>
    </>
  );
}

function ColumnJobActions({
  routine,
  children
}: Readonly<{ routine: boolean; children: ReactNode }>) {
  return <div
    className="column-job-lifecycle-actions"
    data-layout={routine ? "routine" : "stacked"}
  >{children}</div>;
}

function NewJobFromSelectedIcon() {
  return <svg viewBox="0 0 24 24">
    <path d="M8 7V4h12v12h-3" />
    <path d="M4 8h12v12H4zM10 11v6M7 14h6" />
  </svg>;
}

type ColumnJobDetailsLayoutProps = Readonly<{
  description: ReactNode;
  facts: ReactNode;
  analysisInput: ReactNode;
  afterAnalysisInput: ReactNode;
} & (
  { lifecycle: "draft" } |
  { lifecycle: "persisted"; jobAnalysisColor: IdentityColorStyle }
)>;

function ColumnJobDetailsLayout(props: ColumnJobDetailsLayoutProps) {
  const {
    lifecycle,
    description,
    facts,
    analysisInput,
    afterAnalysisInput
  } = props;
  const jobAnalysisColor = lifecycle === "persisted"
    ? props.jobAnalysisColor
    : undefined;
  return <>
    <article
      className="column-workspace__item column-job-details__summary-card"
      style={jobAnalysisColor}
      data-job-lifecycle={lifecycle}
    >
      {description}
      {facts}
    </article>
    {lifecycle === "draft" ? (
      <div
        className="column-workspace__item column-job-details__analysis-input-card"
        data-job-lifecycle={lifecycle}
      >{analysisInput}</div>
    ) : (
      <section
        className="column-workspace__item column-job-details__analysis-input-card"
        style={jobAnalysisColor}
        data-job-lifecycle={lifecycle}
        aria-label="Analysis input"
      >
        {analysisInput}
      </section>
    )}
    {afterAnalysisInput}
  </>;
}

function ColumnJobDescriptionEditor({
  selected,
  editor,
  actions
}: Readonly<{
  selected: SelectedJobDetailsView;
  editor: SelectedJobDescriptionEditor;
  actions: SelectedJobDetailsPanelActions;
}>) {
  return (
    <div className="column-job-description-editor">
      <ColumnJobDescriptionInput
        value={editor.draft}
        readOnly={editor.busy}
        invalid={editor.invalid}
        describedBy="column-job-description-status"
        onChange={editor.changeDraft}
      />
      {editor.remoteChanged ? (
        <span role="alert">
          The saved description changed. Reset to discard your draft and use
          the saved version.
        </span>
      ) : null}
      <div className="column-workspace__actions column-job-description-editor__actions">
        <ColumnSymbolButton
          label={editor.saveLabel}
          symbol={<SaveDescriptionIcon />}
          busy={editor.busy}
          disabled={editor.saveDisabled}
          onClick={() => actions.onSaveDescription(editor.draft)}
        />
        <ColumnSymbolButton
          label={selected.descriptionUpdate.kind === "preparing"
            ? "Cancel preparation"
            : "Reset"}
          symbol={<ResetDescriptionIcon />}
          busy={false}
          disabled={selected.descriptionUpdate.kind === "preparing"
            ? false
            : !editor.changed || editor.busy}
          onClick={selected.descriptionUpdate.kind === "preparing"
            ? actions.onCancelDescriptionPreparation
            : editor.resetDraft}
        />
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

function ColumnJobDescriptionInput({
  value,
  readOnly,
  invalid,
  describedBy,
  onChange
}: Readonly<{
  value: string;
  readOnly: boolean;
  invalid: boolean;
  describedBy: string | undefined;
  onChange: (value: string) => void;
}>) {
  return (
    <textarea
      className="column-workspace__plain-textarea column-job-description-input"
      rows={1}
      aria-label="Job description"
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      placeholder={JOB_DESCRIPTION_HINT}
      value={value}
      readOnly={readOnly}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  );
}

function SaveDescriptionIcon() {
  return (
    <svg viewBox="0 0 24 24">
      <path d="M5 3h11l3 3v15H5z" />
      <path d="M8 3v6h8V3M8 21v-8h8v8" />
    </svg>
  );
}

function ResetDescriptionIcon() {
  return (
    <svg viewBox="0 0 24 24">
      <path d="m9 7-5 5 5 5" />
      <path d="M5 12h8a6 6 0 0 1 6 6" />
    </svg>
  );
}

function JobProviderSelection({
  selection,
  jobAnalysisColor,
  manualReadStatus,
  actions,
  editActions
}: Readonly<{
  selection: ColumnJobProviderSelection;
  jobAnalysisColor: IdentityColorStyle;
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
      style={jobAnalysisColor}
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
          <ColumnSymbolButton
            label="Load provider selection"
            symbol={<ReloadIcon />}
            busy={loadAction.busy}
            disabled={loadAction.blocked}
            onClick={actions.onRead}
          />
        ) : state.kind === "ready" ? (
          <ColumnSymbolButton
            label="Edit provider selection"
            symbol={<EditIcon />}
            busy={false}
            disabled={state.editDisabled}
            onClick={actions.onBeginEdit}
          />
        ) : state.kind === "saving" ? (
          <>
            <ColumnSymbolButton
              label="Save provider selection"
              symbol={<SaveDescriptionIcon />}
              busy
              disabled={false}
            />
            <ColumnSymbolButton
              label="Cancel provider selection edit"
              symbol={<ResetDescriptionIcon />}
              busy={false}
              disabled
            />
          </>
        ) : (
          <>
            <ColumnSymbolButton
              label="Save provider selection"
              symbol={<SaveDescriptionIcon />}
              busy={false}
              disabled={state.saveDisabled}
              onClick={editActions.onApplyEdit}
            />
            <ColumnSymbolButton
              label="Cancel provider selection edit"
              symbol={<ResetDescriptionIcon />}
              busy={false}
              disabled={false}
              onClick={editActions.onDiscardEdit}
            />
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

function ReloadIcon() {
  return <svg viewBox="0 0 24 24">
    <path d="M19 7v5h-5M19 12a7 7 0 1 0-2 4.9" />
  </svg>;
}

function EditIcon() {
  return <svg viewBox="0 0 24 24">
    <path d="m4 20 4.5-1 10-10-3.5-3.5-10 10zM13.5 7l3.5 3.5" />
  </svg>;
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
  return <ColumnOneWayDisclosure
    label="Additional Job details"
    className="column-job-details__secondary-facts"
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
  </ColumnOneWayDisclosure>;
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
      return <ReadOnlyJobInput
        specification={selected.specification.specification}
      />;
    case "conflicted":
      return <p role="alert">
        The service returned conflicting details for this job. Refresh jobs;
        if it continues, select another job.
      </p>;
    case "error":
      return <div className="column-workspace__actions">
        <p role="alert">{selected.specification.message}</p>
        <ColumnSymbolButton
          label="Retry loading analysis input"
          symbol="↻"
          busy={readAction.busy}
          disabled={readAction.blocked}
          onClick={actions.onReadSpecification}
        />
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
    case "input-invalid":
    case "update-failed":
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
