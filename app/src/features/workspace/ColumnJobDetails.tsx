import { StopOperationIcon, PauseOperationIcon } from "../../ui/OperationInterruptionButton";
import { jobDescriptionRecoveryMessage } from "./selected-job-details-panel-model";
import type { DescriptionDrafts } from "./use-description-draft";
import { DescriptionField } from "../../ui/DescriptionField";
import { JobDescriptionEditor } from "./JobDescriptionEditor";
import { ColumnSelectionSummary } from "./ColumnSelectionSummary";
import { JobCreateReadFailure } from "./JobCreateReadFailure";
import { ColumnSelectionActions } from "./ColumnSelectionActions";
import { ColumnProviderSelectionRecovery } from "./ColumnProviderSelectionRecovery";
/** Renders either the selected persisted Job or the current Job submission. */
import { useEffect, useRef, type ReactNode } from "react";
import { useFocusOwnership } from "../focus-ownership";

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
import { PersistedJobDetails } from "../job-details/PersistedJobDetails";
import { JobDetailsCards } from "../job-details/JobDetailsCards";
import { ReadOnlyJobInput } from "../job-details/ReadOnlyJobInput";
import { DetailCard } from "../../ui/DetailCard";
import { DetailCardContent } from "../../ui/DetailCardContent";
import {
  DetailCardActions,
  DetailCardHeader
} from "../../ui/DetailCardHeader";
import { DetailFacts } from "../../ui/DetailFacts";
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
import { SymbolButton } from "../../ui/SymbolButton";
import type { JobProviderSelectionPanelActions } from "./JobProviderSelectionPanel";
import type { ColumnJobProviderSelection } from "./column-job-provider-selection";
import type { JobProviderSelectionEditActions } from "./job-panel-bindings";
import type { SelectedJob } from "./selected-job-state";
import {
  useSelectedJobDescriptionEditor,
  type SelectedJobDescriptionEditor
} from "./use-selected-job-description-editor";
import type { SelectedJobManualReadStatus } from "./workspace-view";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";
import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import { DeleteIcon } from "../../ui/DeleteIcon";
import {
  analysisIdentityColor,
  type IdentityColorStyle
} from "../../ui/identity-color";
import { JOB_CREATE_LABELS, JOB_CREATE_RETRY_MESSAGE } from "./job-create-presentation";
import { JOB_LABELS } from "./job-presentation";
import { ACTION_LABELS } from "../../ui/action-presentation";
import { METADATA_LABELS, RESOURCE_LABELS, REFERENCE_LABELS } from "../../ui/resource-presentation";

export type ColumnJobDetailsTarget = "job-create" | "selected-job";

export function ColumnJobDetails({
  target,
  identityColorKey,
  jobCreate,
  selectedJob,
  selectedJobIsCurrent,
  selectedJobInputIsLoading,
  manualReadStatus,
  providerSelection,
  providerSelectionActions,
  providerSelectionEditActions,
  attachments,
  stateUpdate,
  retainedDesiredState,
  blockedDeletionCandidate,
  cancellation,
  deletion,
  newFromSelected,
  descriptionRetention,
  onDiscardDraft
}: Readonly<{
  target: ColumnJobDetailsTarget;
  identityColorKey: number;
  jobCreate: JobCreatePanelProps;
  selectedJob: SelectedJobDetailsPanelBinding;
  selectedJobIsCurrent: boolean;
  selectedJobInputIsLoading: boolean;
  manualReadStatus: SelectedJobManualReadStatus;
  providerSelection: ColumnJobProviderSelection;
  providerSelectionActions: JobProviderSelectionPanelActions;
  providerSelectionEditActions: JobProviderSelectionEditActions;
  attachments: ReactNode;
  stateUpdate: JobStateUpdateBinding;
  retainedDesiredState?: JobAdmissionState;
  blockedDeletionCandidate?: SelectedJob;
  cancellation: JobCancellationPanelProps;
  deletion: JobDeletionBinding;
  newFromSelected: Readonly<{
    disabled: boolean;
    onStart: () => void;
  }>;
  descriptionRetention?: Readonly<{ drafts: DescriptionDrafts; key: string }>;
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
          blocked={stateUpdate.blocked ?? false}
          manualReadStatus={manualReadStatus}
          {...(retainedDesiredState === undefined
            ? {}
            : { retainedDesiredState })}
        />;
  const cancellationControl = <ColumnJobCancellation
    model={cancellation.model}
    actions={cancellation.actions}
    blocked={cancellation.blocked ?? false}
    showSelectedAction={showSelectedAction}
  />;
  const deletionControl = <ColumnJobDeletion
    model={deletionModel}
    actions={deletion.actions}
    blocked={deletion.blocked ?? false}
    {...(blockedDeletionCandidate === undefined
      ? {}
      : { blockedCandidate: blockedDeletionCandidate })}
  />;
  const lifecycleActions = <>
    {stateUpdateControl}
    {cancellationControl}
    {deletionControl}
  </>;
  return (
    <div className="column-workspace__content" data-horizontal-pan-background>
      <ColumnProviderSelectionRecovery recovery={providerSelection.recovery} jobDisplayed={providerSelection.visible} />
      {unrelatedRecovery === null ? null : <JobDescriptionRecovery
        recovery={unrelatedRecovery} actions={selectedJob.actions}
      />}
      {target !== "job-create" ? null : <JobCreateDetails
        model={jobCreate.model}
        actions={jobCreate.actions}
        identityColorKey={identityColorKey}
        {...(onDiscardDraft === undefined ? {} : { onDiscardDraft })}
      />}
      {target === "selected-job" && selected === null && unrelatedRecovery === null &&
        !cancellationVisible &&
        (deletionModel.kind === "hidden" || deletionModel.kind === "committed") &&
        visibleStateUpdate === null
        ? <ColumnStateIndicator kind="unknown" label="Job details unknown." /> : null}
      {selected === null ? null : (
        <SelectedJobDetails
          key={selected.resourceKey}
          selected={selected}
          visible={target === "selected-job"}
          identityColorKey={identityColorKey}
          inputIsLoading={selectedJobInputIsLoading}
          manualReadStatus={manualReadStatus}
          actions={selectedJob.actions}
          providerSelection={providerSelection}
          providerSelectionActions={providerSelectionActions}
          providerSelectionEditActions={providerSelectionEditActions}
          newFromSelected={newFromSelected}
          {...(descriptionRetention === undefined ? {} : { descriptionRetention })}
          lifecycleActions={lifecycleActions}
          attachments={attachments}
        />
      )}
      {target === "selected-job" && selected !== null ? null : <>
        {attachments}
        <ColumnJobActions>{lifecycleActions}</ColumnJobActions>
      </>}
    </div>
  );
}

function JobCreateDetails({
  model,
  actions,
  identityColorKey,
  onDiscardDraft
}: JobCreatePanelProps & Readonly<{
  identityColorKey: number;
  onDiscardDraft?: () => void;
}>) {
  const ownerRef = useRef<HTMLDivElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const analysisRef = useRef<HTMLTextAreaElement>(null);
  const focusOwned = useFocusOwnership(ownerRef);
  const issue = model.mode.kind === "editing" ? model.mode.issue : undefined;
  useEffect(() => {
    if (issue?.kind !== "input" || !focusOwned.current) return;
    (issue.target === "description" ? descriptionRef : analysisRef).current?.focus();
  }, [issue, focusOwned]);
  if (model.mode.kind === "committed") {
    return model.mode.jobRead.status === "failed"
      ? <JobCreateReadFailure read={model.mode.jobRead} />
      : <ColumnStateIndicator kind="loading" label="Loading Job details." />;
  }
  const editingIssue = model.mode.kind === "editing"
    ? model.mode.issue
    : undefined;
  const inputIssue = editingIssue?.kind === "input" ? editingIssue : undefined;
  const issueTarget = inputIssue?.target;
  const jobAnalysisColor = model.draft.analysisKindRef === null
    ? undefined
    : analysisIdentityColor(model.draft.analysisKindRef, identityColorKey);
  return <div className="job-create-details" ref={ownerRef}>
    <JobDetailsCards
      variant="draft"
      {...(jobAnalysisColor === undefined ? {} : { style: jobAnalysisColor })}
      description={(
        <div className="column-workspace__field">
          <DescriptionField ref={descriptionRef} label={JOB_LABELS.newDescription} placeholder={JOB_DESCRIPTION_HINT}
            value={model.draft.description}
            readOnly={model.draft.locked}
            invalid={issueTarget === "description"}
            onChange={actions.onDescriptionChange}
          />
        </div>
      )}
      facts={(
        <DetailFacts>
          <JobFact
            label={RESOURCE_LABELS.project}
            value={model.draft.displayedProjectRef}
            identifierLabel={REFERENCE_LABELS.project}
          />
          <JobFact
            label={RESOURCE_LABELS.analysis}
            value={model.draft.analysisKindRef}
            identifierLabel={REFERENCE_LABELS.analysisKind}
          />
          <JobFact
            label={METADATA_LABELS.operation}
            value={model.draft.operationRef}
            identifierLabel={REFERENCE_LABELS.operation}
          />
        </DetailFacts>
      )}
      analysisInput={(
        <div className="column-workspace__field">
          <textarea ref={analysisRef}
            className="column-workspace__plain-textarea column-job-create__analysis-input"
            aria-label={RESOURCE_LABELS.analysisInput}
            aria-invalid={issueTarget === "analysis-input" || undefined}
            placeholder={JOB_ANALYSIS_INPUT_HINT}
            value={model.draft.specification}
            readOnly={model.draft.locked}
            onChange={(event) => actions.onSpecificationChange(
              event.currentTarget.value
            )}
          />
        </div>
      )}
    />
    <JobCreateActions
      mode={model.mode}
      actions={actions}
      {...(onDiscardDraft === undefined ? {} : { onDiscardDraft })}
    />
  </div>;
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
        <SymbolButton
          label={JOB_CREATE_LABELS.create}
          symbol="+"
          aria-describedby={mode.start.status === "ready"
            ? undefined
            : "column-job-create-admission-status"}
          disabled={false}
          busy={false}
          {...(mode.start.status === "blocked" ? { blocked: true } : { onClick: actions.onSubmit })}
        />
        {onDiscardDraft === undefined ? null : (
          <ArmedDestructiveAction
            label="Discard draft"
            confirmationLabel="Discard draft?"
            symbol={<DeleteIcon />}
            onConfirm={onDiscardDraft}
          />
        )}
        {mode.start.status === "ready"
          ? null
          : <span
              className="column-workspace__state-label"
              id="column-job-create-admission-status"
            >{columnJobCreateBlockedMessage(mode.start.reason)}</span>}
      </div>;
    case "signing":
      return <div className="column-workspace__actions">
        <SymbolButton
          label={mode.busyCommand}
          symbol="+"
          disabled
          aria-busy="true"
          busy={false}
        />
        <SymbolButton
          label={mode.cancelPreparationLabel}
          symbol={<StopOperationIcon />}
          disabled={false}
          busy={false}
          onClick={actions.onCancelPreparation}
        />
      </div>;
    case "awaiting-confirmation":
      return <div className="column-workspace__actions">
        <SymbolButton
          label={mode.busyCommand}
          symbol="+"
          disabled
          aria-busy="true"
          busy={false}
        />
        <SymbolButton
          label={ACTION_LABELS.stopWaiting}
          symbol={<StopOperationIcon />}
          disabled={false}
          busy={false}
          onClick={actions.onStopWaiting}
        />
      </div>;
    case "unconfirmed":
      return <div className="column-workspace__actions">
        <SymbolButton
          label={JOB_CREATE_LABELS.retry}
          symbol="↻"
          aria-describedby={mode.recovery.retryBlockedMessage === undefined
            ? undefined
            : "column-job-create-retry-status"}
          disabled={false}
          busy={false}
          {...(!mode.recovery.canRetrySubmission ? { blocked: true } : { onClick: actions.onRetrySameSubmission })}
        />
        <p>{JOB_CREATE_RETRY_MESSAGE}</p>
        {mode.recovery.retryBlockedMessage === undefined ? null : (
          <span
            className="column-workspace__state-label"
            id="column-job-create-retry-status"
          >{mode.recovery.retryBlockedMessage}</span>
        )}
      </div>;
    case "rejected":
      return <div className="column-workspace__actions">
        <SymbolButton
          label={JOB_CREATE_LABELS.tryAgain}
          symbol="↻"
          aria-describedby={mode.retryBlockedMessage === undefined
            ? undefined
            : "column-job-create-retry-status"}
          disabled={false}
          busy={false}
          {...(!mode.retryAllowed ? { blocked: true } : { onClick: actions.onRetrySameSubmission })}
        />
        {onDiscardDraft === undefined ? null : (
          <ArmedDestructiveAction
            label="Discard draft"
            confirmationLabel="Discard draft?"
            symbol={<DeleteIcon />}
            onConfirm={onDiscardDraft}
          />
        )}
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
      return "Finish or cancel adding the credential first.";
    case "credential-required":
      return "Add or select a credential. Signed requests also require an HTTPS API address.";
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
  visible,
  identityColorKey,
  inputIsLoading,
  manualReadStatus,
  actions,
  providerSelection,
  providerSelectionActions,
  providerSelectionEditActions,
  newFromSelected,
  descriptionRetention,
  lifecycleActions,
  attachments
}: Readonly<{
  selected: SelectedJobDetailsView;
  visible: boolean;
  identityColorKey: number;
  inputIsLoading: boolean;
  manualReadStatus: SelectedJobManualReadStatus;
  actions: SelectedJobDetailsPanelActions;
  providerSelection: ColumnJobProviderSelection;
  providerSelectionActions: JobProviderSelectionPanelActions;
  providerSelectionEditActions: JobProviderSelectionEditActions;
  newFromSelected: Readonly<{
    disabled: boolean;
    onStart: () => void;
  }>;
  descriptionRetention?: Readonly<{ drafts: DescriptionDrafts; key: string }>;
  lifecycleActions: ReactNode;
  attachments: ReactNode;
}>) {
  const descriptionEditor = useSelectedJobDescriptionEditor(
    selected,
    descriptionRetention
  );
  if (!visible) {
    const update = selected.descriptionUpdate;
    if (update.kind !== "preparing" && update.kind !== "running" &&
      update.kind !== "unconfirmed" && update.kind !== "not-tracked") return null;
    return <DetailCard><DetailCardContent>
      <DetailCardHeader><strong>{ACTION_LABELS.descriptionUpdate}</strong></DetailCardHeader>
      <ColumnOpaqueIdentifier value={selected.facts.jobRef} label="Description update Job" />
      {update.kind === "preparing" ? <SymbolButton
        label={ACTION_LABELS.cancelPreparation}
        symbol={<StopOperationIcon />}
        disabled={false}
        busy={false}
        onClick={actions.onCancelDescriptionPreparation}
      /> : null}
      {update.kind === "running" ? <ColumnStateIndicator kind="loading" label="Saving description." /> : null}
      <span className="column-workspace__state-label" role="status">{descriptionEditor.statusMessage}</span>
      <ColumnJobDescriptionRecovery recovery={descriptionEditor.recovery} statusMessage={descriptionEditor.statusMessage} actions={actions} />
    </DetailCardContent></DetailCard>;
  }
  const newFromSelectedDisabled = newFromSelected.disabled ||
    descriptionEditor.changed;
  const jobAnalysisColor = analysisIdentityColor(
    selected.facts.analysisKindRef,
    identityColorKey
  );
  return (
    <>
      <PersistedJobDetails
        facts={selected.facts}
        style={jobAnalysisColor}
        description={{
          kind: "editor",
          content: <ColumnJobDescriptionEditor
            selected={selected}
            editor={descriptionEditor}
            actions={actions}
          />
        }}
        analysisInput={(
          <SelectedJobSpecification
            selected={selected}
            inputIsLoading={inputIsLoading}
            manualReadStatus={manualReadStatus}
            actions={actions}
          />
        )}
      />
      {attachments}
      <JobProviderSelection
        selection={providerSelection}
        jobAnalysisColor={jobAnalysisColor}
        manualReadStatus={manualReadStatus}
        actions={providerSelectionActions}
        editActions={providerSelectionEditActions}
      />
      <ColumnJobActions>
        <div className="column-workspace__actions">
          <SymbolButton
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

function ColumnJobActions({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="column-job-lifecycle-actions">{children}</div>;
}

function NewJobFromSelectedIcon() {
  return <svg viewBox="0 0 24 24">
    <path d="M8 7V4h12v12h-3" />
    <path d="M4 8h12v12H4zM10 11v6M7 14h6" />
  </svg>;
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
    <JobDescriptionEditor editor={editor} savedDescription={selected.currentDescription}
      statusId="column-job-description-status" onSave={actions.onSaveDescription}
      onCancelPreparation={selected.descriptionUpdate.kind === "preparing"
        ? actions.onCancelDescriptionPreparation : undefined}>
      <span
        id="column-job-description-status"
        className="column-workspace__state-label"
        aria-live="polite"
        aria-atomic="true"
      >{editor.statusMessage}</span>
      <ColumnJobDescriptionRecovery
        recovery={editor.recovery}
        statusMessage={editor.statusMessage}
        actions={actions}
      />
    </JobDescriptionEditor>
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

  const loadAction = selectedJobManualReadAction(
    manualReadStatus,
    {
      blocked: state.kind === "unknown" && state.loading,
      busy: state.kind === "unknown" && state.loading
    }
  );
  return (
    <DetailCard
      as="section"
      className="column-job-providers"
      style={jobAnalysisColor}
      aria-label="Job providers"
    >
      <DetailCardContent>
        <DetailCardHeader><strong>{RESOURCE_LABELS.providers}</strong></DetailCardHeader>
        <div
          className="column-job-selection-summary"
          aria-live="polite"
        >
          {state.kind === "unknown" && state.selectedProviders === undefined ? (
            <ColumnStateSymbol
              kind={state.loading ? "loading" : "unknown"}
              label={state.loading ? "Loading provider selection" : "Provider selection unknown"}
            />
          ) : (
            state.kind === "unconfirmed" ? <ColumnStateSymbol kind="unknown" label="Provider selection unconfirmed" />
              : <ColumnSelectionSummary navigateMembers noun="provider" members={(state.selectedProviders ?? []).map((provider) => ({
                reference: provider.providerRef, label: provider.label
              }))} />
          )}
        </div>
        {state.kind === "unknown" && state.failureMessage !== null
          ? <p role="alert">Could not load provider selection. {state.failureMessage}</p> : null}
        <ColumnSelectionActions label="provider selection"
          disabledReason={state.kind === "ready" || state.kind === "editing" ? selection.mutationDisabledReason : undefined}
          mode={state.kind === "unknown" || state.kind === "unconfirmed" ? "load"
            : state.kind === "ready" ? "edit" : "save"}
          busy={state.kind === "saving" ||
            ((state.kind === "unknown" || state.kind === "unconfirmed") && loadAction.busy)}
          disabled={state.kind === "unknown" || state.kind === "unconfirmed" ? loadAction.blocked
            : state.kind === "ready" ? state.editDisabled
            : state.kind === "editing" ? state.saveDisabled : false}
          onAction={state.kind === "unknown" || state.kind === "unconfirmed" ? actions.onRead
            : state.kind === "ready" ? actions.onBeginEdit : editActions.onApplyEdit}
          onCancel={editActions.onDiscardEdit} />
      </DetailCardContent>
    </DetailCard>
  );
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
      return <p role="alert">{selected.specification.message}</p>;
    case "error":
      return <div className="column-workspace__actions">
        <p role="alert">{selected.specification.message}</p>
        <SymbolButton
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
    <DetailCard as="section" aria-label={ACTION_LABELS.descriptionRecovery}>
      <DetailCardContent>
        <DetailCardHeader>
          <strong>{ACTION_LABELS.descriptionRecovery}</strong>
        </DetailCardHeader>
        <p>{jobDescriptionRecoveryMessage(recovery.kind)}</p>
        <DetailFacts>
          <JobFact label={RESOURCE_LABELS.job} value={recovery.jobRef} identifierLabel={REFERENCE_LABELS.job} />
          <JobFact label={RESOURCE_LABELS.project} value={recovery.projectRef} identifierLabel={REFERENCE_LABELS.project} />
          <JobFact label={METADATA_LABELS.principal} value={recovery.actorRef} identifierLabel="Principal reference" />
          <JobFact label={METADATA_LABELS.apiOrigin} value={recovery.apiOrigin} />
        </DetailFacts>
        <DetailCardActions>
          <JobRecoveryActions recovery={recovery} actions={actions} />
        </DetailCardActions>
      </DetailCardContent>
    </DetailCard>
  );
}

function ColumnJobDescriptionRecovery({ recovery, statusMessage, actions }: Readonly<{
  recovery: SelectedJobDescriptionEditor["recovery"];
  statusMessage: string;
  actions: SelectedJobDetailsPanelActions;
}>) {
  if (recovery === null) return null;
  return <div className="column-workspace__actions">
    <span aria-hidden="true">{statusMessage}</span>
    <JobRecoveryActions recovery={recovery} actions={actions} />
  </div>;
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
    <SymbolButton
      label="Pause recovery"
      symbol={<PauseOperationIcon />}
      disabled={false}
      busy={false}
      onClick={actions.onPauseDescriptionRecovery}
    />
  ) : (
    <>
        <SymbolButton
          label="Resume recovery"
          symbol="▶"
          disabled={false}
          busy={false}
          onClick={actions.onResumeDescriptionRecovery}
        />
        <SymbolButton
          label="Discard recovery"
          symbol="×"
          disabled={false}
          busy={false}
          onClick={actions.onDiscardDescriptionRecovery}
        />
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
