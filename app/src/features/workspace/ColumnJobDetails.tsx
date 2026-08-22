/** Renders either the selected persisted Job or the current Job submission. */
import type { JobCreatePanelProps } from "./JobCreatePanel";
import type { JobCancellationPanelProps } from "./JobCancellationPanel";
import type { JobCreatePanelMode } from "./job-create-panel-model";
import type {
  JobDescriptionRecoveryView,
  SelectedJobDescriptionUpdateView,
  SelectedJobDetailsView
} from "./selected-job-details-panel-model";
import type { SelectedJobDetailsPanelProps } from "./SelectedJobDetailsPanel";
import {
  ColumnJobStateUpdate,
  columnJobStateUpdateIsVisible
} from "./ColumnJobStateUpdate";
import { columnJobStateSentence } from "./column-job-state-display";
import {
  jobStateUpdatePanelModel,
  type JobStateUpdateBinding
} from "./job-state-update-panel-model";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { ColumnJobCancellation } from "./ColumnJobCancellation";
import { ColumnStateIndicator } from "./ColumnStateIndicator";
import {
  JOB_ANALYSIS_INPUT_HINT,
  JOB_DESCRIPTION_HINT
} from "./job-input-hints";
import { RelativeTime } from "../RelativeTime";
import { AdmittedButton } from "../../ui/AdmittedButton";

export type ColumnJobDetailsTarget = "job-create" | "selected-job";

export function ColumnJobDetails({
  target,
  jobCreate,
  selectedJob,
  selectedJobIsCurrent,
  selectedJobInputIsLoading,
  stateUpdate,
  cancellation,
  onOpenCreatedJob
}: Readonly<{
  target: ColumnJobDetailsTarget;
  jobCreate: JobCreatePanelProps;
  selectedJob: SelectedJobDetailsPanelProps;
  selectedJobIsCurrent: boolean;
  selectedJobInputIsLoading: boolean;
  stateUpdate: JobStateUpdateBinding;
  cancellation: JobCancellationPanelProps;
  onOpenCreatedJob: () => void;
}>) {
  const selected = selectedJobIsCurrent ? selectedJob.model.selected : null;
  const unrelatedRecovery = selectedJob.model.unrelatedRecovery;
  const cancellationVisible = cancellation.model.cancellation.kind !== "idle";
  const stateUpdateModel = jobStateUpdatePanelModel(
    stateUpdate.state,
    stateUpdate.selectedJob
  );
  const showSelectedAction = target === "selected-job" && selectedJobIsCurrent;
  const stateUpdateVisible = columnJobStateUpdateIsVisible(
    stateUpdateModel,
    showSelectedAction
  );
  return (
    <div className="column-workspace__content" data-horizontal-pan-background>
      {target === "job-create" ? (
        <JobCreateDetails
          model={jobCreate.model}
          actions={jobCreate.actions}
          onOpenCreatedJob={onOpenCreatedJob}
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
            !cancellationVisible && !stateUpdateVisible ? (
            <ColumnStateIndicator kind="unknown" label="Job details unknown." />
          ) : (
            selected === null ? null : (
              <SelectedJobDetails
                selected={selected}
                inputIsLoading={selectedJobInputIsLoading}
                actions={selectedJob.actions}
              />
            )
          )}
        </>
      )}
      <ColumnJobStateUpdate
        model={stateUpdateModel}
        showSelectedAction={showSelectedAction}
        actions={stateUpdate.actions}
      />
      <ColumnJobCancellation
        model={cancellation.model}
        actions={cancellation.actions}
        showSelectedAction={target === "selected-job" && selectedJobIsCurrent}
      />
    </div>
  );
}

function JobCreateDetails({
  model,
  actions,
  onOpenCreatedJob
}: JobCreatePanelProps & Readonly<{ onOpenCreatedJob: () => void }>) {
  const committed = model.mode.kind === "committed" ? model.mode : null;
  return (
    <>
      <article className="column-workspace__item column-job-create__field-card">
        <div className="column-workspace__field">
          <textarea
            className="column-job-create__textarea column-job-create__description"
            aria-label="Job description"
            aria-invalid={(model.mode.kind === "editing" &&
              model.mode.issueTarget === "description") || undefined}
            aria-describedby={model.mode.kind === "editing" &&
              model.mode.issueTarget === "description"
              ? "column-job-create-input-issue"
              : undefined}
            placeholder={JOB_DESCRIPTION_HINT}
            value={model.draft.description}
            readOnly={model.draft.locked}
            onChange={(event) => actions.onDescriptionChange(
              event.currentTarget.value
            )}
          />
          {model.mode.kind === "editing" &&
            model.mode.issueTarget === "description"
            ? <span id="column-job-create-input-issue" role="alert">{
                model.mode.issueMessage
              }</span>
            : null}
        </div>
        <dl className="column-job-details__facts">
          <JobFact
            label="Project"
            value={committed?.result.projectRef ?? model.draft.displayedProjectRef}
            identifierLabel="Project reference"
          />
          <JobFact
            label="Analysis"
            value={committed?.result.analysisKindRef ?? model.draft.analysisKindRef}
            identifierLabel="Analysis kind reference"
          />
          <JobFact
            label="Operation"
            value={model.draft.operationRef}
            identifierLabel="Operation reference"
          />
          {committed === null ? null : <>
            <JobFact
              label="Job"
              value={committed.result.jobRef}
              identifierLabel="Created Job reference"
            />
            <JobFact label="HTTP status" value={String(committed.result.httpStatus)} />
            <JobFact
              label="Input fingerprint"
              value={committed.result.specificationFingerprint}
              identifierLabel="Specification fingerprint"
            />
          </>}
        </dl>
      </article>
      <div className="column-workspace__item column-job-create__field-card">
        <div className="column-workspace__field">
          <textarea
            className="column-job-create__textarea column-job-create__analysis-input"
            aria-label="Analysis input"
            aria-invalid={(model.mode.kind === "editing" &&
              model.mode.issueTarget === "analysis-input") || undefined}
            aria-describedby={model.mode.kind === "editing" &&
              model.mode.issueTarget === "analysis-input"
              ? "column-job-create-input-issue"
              : undefined}
            placeholder={JOB_ANALYSIS_INPUT_HINT}
            value={model.draft.specification}
            readOnly={model.draft.locked}
            onChange={(event) => actions.onSpecificationChange(
              event.currentTarget.value
            )}
          />
          {model.mode.kind === "editing" &&
            model.mode.issueTarget === "analysis-input"
            ? <span id="column-job-create-input-issue" role="alert">{
                model.mode.issueMessage
              }</span>
            : null}
        </div>
      </div>
      <JobCreateActions
        mode={model.mode}
        actions={actions}
        onOpenCreatedJob={onOpenCreatedJob}
      />
    </>
  );
}

function JobCreateActions({
  mode,
  actions,
  onOpenCreatedJob
}: Readonly<{
  mode: JobCreatePanelMode;
  actions: JobCreatePanelProps["actions"];
  onOpenCreatedJob: () => void;
}>) {
  switch (mode.kind) {
    case "editing":
      return <div className="column-workspace__actions">
        <AdmittedButton
          blocked={mode.start.status === "blocked"}
          aria-describedby={mode.admissionMessage === undefined
            ? undefined
            : "column-job-create-admission-status"}
          onClick={actions.onSubmit}
        >Create job</AdmittedButton>
        {mode.admissionMessage === undefined
          ? null
          : <span
              className="column-workspace__state-label"
              id="column-job-create-admission-status"
            >{mode.admissionMessage}</span>}
        {mode.issueMessage === undefined || mode.issueTarget !== undefined
          ? null
          : <span id="column-job-create-input-issue" role="alert">{
              mode.issueMessage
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
        <button
          type="button"
          disabled={!mode.recovery.canRetrySubmission}
          aria-describedby={mode.recovery.retryBlockedMessage === undefined
            ? undefined
            : "column-job-create-retry-status"}
          onClick={actions.onRetrySameSubmission}
        >Retry same submission</button>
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
        <button
          type="button"
          disabled={!mode.retryAllowed}
          aria-describedby={mode.retryBlockedMessage === undefined
            ? undefined
            : "column-job-create-retry-status"}
          onClick={actions.onRetrySameSubmission}
        >Try same submission again</button>
        <span role="status">{mode.outcomeMessage}</span>
        {mode.retryBlockedMessage === undefined ? null : (
          <span
            className="column-workspace__state-label"
            id="column-job-create-retry-status"
          >{mode.retryBlockedMessage}</span>
        )}
      </div>;
    case "committed":
      return <div className="column-workspace__actions">
        <button
          type="button"
          disabled={!mode.openCreatedJobAllowed}
          onClick={onOpenCreatedJob}
        >Open created job</button>
        <button type="button" onClick={actions.onStartNewSubmission}>
          Start new job
        </button>
        <span role="status">
          {mode.result.replayed
            ? "Existing job returned from an exact replay."
            : "Job created."}
        </span>
      </div>;
  }
}

function SelectedJobDetails({
  selected,
  inputIsLoading,
  actions
}: Readonly<{
  selected: SelectedJobDetailsView;
  inputIsLoading: boolean;
  actions: SelectedJobDetailsPanelProps["actions"];
}>) {
  return (
    <>
      <article className="column-workspace__item">
        <strong>{selected.currentDescription}</strong>
        {selected.retained ? (
          <small role="status">
            Showing the last successful Jobs refresh. Refresh Jobs before acting.
          </small>
        ) : null}
        <dl className="column-job-details__facts column-job-details__selected-facts">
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
        <details
          key={selected.resourceKey}
          className="column-job-details__secondary-facts"
        >
          <summary
            className="column-workspace__symbol-summary"
            aria-label="Additional Job details"
          >
            <span aria-hidden="true">…</span>
          </summary>
          <dl className="column-job-details__facts column-job-details__selected-facts">
            <JobFact label="Project" value={selected.facts.projectRef} identifierLabel="Project reference" />
            <JobFact label="Submitter" value={selected.facts.submitterRef} identifierLabel="Submitter reference" />
            <JobFact label="Operation" value={selected.facts.operationRef} identifierLabel="Operation reference" />
            <JobFact
              label="Request fingerprint"
              value={selected.facts.requestFingerprint}
              identifierLabel="Request fingerprint"
            />
            <JobFact
              label="Input fingerprint"
              value={selected.facts.specificationFingerprint}
              identifierLabel="Specification fingerprint"
            />
          </dl>
        </details>
        <SelectedJobDescriptionUpdate
          update={selected.descriptionUpdate}
          actions={actions}
        />
      </article>
      <section
        className="column-workspace__item"
        aria-label="Analysis input"
      >
        <SelectedJobSpecification
          selected={selected}
          inputIsLoading={inputIsLoading}
          actions={actions}
        />
      </section>
    </>
  );
}

function SelectedJobSpecification({
  selected,
  inputIsLoading,
  actions
}: Readonly<{
  selected: SelectedJobDetailsView;
  inputIsLoading: boolean;
  actions: SelectedJobDetailsPanelProps["actions"];
}>) {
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
          type="button"
          aria-label="Retry loading analysis input"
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
  actions: SelectedJobDetailsPanelProps["actions"];
}>) {
  return (
    <article className="column-workspace__item">
      <strong>Description recovery</strong>
      <span role="status">{recovery.message}</span>
      <dl className="column-job-details__facts">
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
  actions
}: Readonly<{
  update: SelectedJobDescriptionUpdateView;
  actions: SelectedJobDetailsPanelProps["actions"];
}>) {
  switch (update.kind) {
    case "none":
    case "saved":
      return null;
    case "preparing":
      return <div className="column-workspace__actions">
        <span role="status">Preparing description update.</span>
        <button
          type="button"
          onClick={actions.onCancelDescriptionPreparation}
        >Cancel preparation</button>
      </div>;
    case "running":
      return <span role="status">Saving description.</span>;
    case "observed":
    case "invalid":
      return <span role="status">{update.message}</span>;
    case "unconfirmed":
    case "not-tracked":
      return <div className="column-workspace__actions">
        <span role="status">{update.message}</span>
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
  actions: SelectedJobDetailsPanelProps["actions"];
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
