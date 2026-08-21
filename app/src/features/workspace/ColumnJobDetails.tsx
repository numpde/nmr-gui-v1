/** Renders either the selected persisted Job or the current Job submission. */
import type { JobCreatePanelProps } from "./JobCreatePanel";
import type { JobCreatePanelMode } from "./job-create-panel-model";
import type {
  JobDescriptionRecoveryView,
  SelectedJobDescriptionUpdateView,
  SelectedJobDetailsView
} from "./selected-job-details-panel-model";
import type { SelectedJobDetailsPanelProps } from "./SelectedJobDetailsPanel";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { RelativeTime } from "../RelativeTime";
import { AdmittedButton } from "../../ui/AdmittedButton";

export type ColumnJobDetailsTarget = "job-create" | "selected-job";

export function ColumnJobDetails({
  target,
  jobCreate,
  selectedJob,
  onOpenCreatedJob
}: Readonly<{
  target: ColumnJobDetailsTarget;
  jobCreate: JobCreatePanelProps;
  selectedJob: SelectedJobDetailsPanelProps;
  onOpenCreatedJob: () => void;
}>) {
  const selected = selectedJob.model.selected;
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
          {selectedJob.model.unrelatedRecovery === null ? null : (
            <JobDescriptionRecovery
              recovery={selectedJob.model.unrelatedRecovery}
              actions={selectedJob.actions}
            />
          )}
          {selected === null ? (
            <p className="column-workspace__empty" role="status">
              <span aria-hidden="true">∅</span>
              <span className="column-workspace__empty-label">
                No job selected.
              </span>
            </p>
          ) : (
            <SelectedJobDetails
              selected={selected}
              actions={selectedJob.actions}
            />
          )}
        </>
      )}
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
    <article className="column-workspace__item">
      <strong>New job</strong>
      <label className="column-workspace__field">
        <span>Description</span>
        <textarea
          aria-label="Job description"
          value={model.draft.description}
          readOnly={model.draft.locked}
          onChange={(event) => actions.onDescriptionChange(
            event.currentTarget.value
          )}
        />
      </label>
      <label className="column-workspace__field">
        <span>Analysis input</span>
        <textarea
          aria-label="Analysis input"
          value={model.draft.specification}
          readOnly={model.draft.locked}
          onChange={(event) => actions.onSpecificationChange(
            event.currentTarget.value
          )}
        />
      </label>
      <JobCreateActions
        mode={model.mode}
        actions={actions}
        onOpenCreatedJob={onOpenCreatedJob}
      />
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
          aria-describedby={mode.statusMessage === undefined
            ? undefined
            : "column-job-create-admission-status"}
          onClick={actions.onSubmit}
        >Create job</AdmittedButton>
        {mode.statusMessage === undefined
          ? null
          : <span
              id="column-job-create-admission-status"
              role="status"
            >{mode.statusMessage}</span>}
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
          onClick={actions.onRetrySameSubmission}
        >Retry same submission</button>
        <span role="status">{mode.statusMessage}</span>
      </div>;
    case "rejected":
      return <div className="column-workspace__actions">
        <button
          type="button"
          disabled={!mode.retryAllowed}
          onClick={actions.onRetrySameSubmission}
        >Try same submission again</button>
        <span role="status">{mode.statusMessage}</span>
      </div>;
    case "committed":
      return <div className="column-workspace__actions">
        <span role="status">
          {mode.result.replayed
            ? "Existing job returned from an exact replay."
            : "Job created."}
        </span>
        <button
          type="button"
          disabled={!mode.openCreatedJobAllowed}
          onClick={onOpenCreatedJob}
        >Open created job</button>
        <button type="button" onClick={actions.onStartNewSubmission}>
          Start new job
        </button>
      </div>;
  }
}

function SelectedJobDetails({
  selected,
  actions
}: Readonly<{
  selected: SelectedJobDetailsView;
  actions: SelectedJobDetailsPanelProps["actions"];
}>) {
  return (
    <article className="column-workspace__item">
      <strong>{selected.currentDescription}</strong>
      {selected.retained ? (
        <small role="status">
          Showing the last successful Jobs refresh. Refresh Jobs before acting.
        </small>
      ) : null}
      <dl className="column-job-details__facts">
        <JobFact
          label="Reference"
          value={selected.facts.jobRef}
          identifierLabel="Job reference"
        />
        <JobFact label="State" value={selected.facts.state} />
        <JobFact label="Project" value={selected.facts.projectRef} identifierLabel="Project reference" />
        <JobFact label="Analysis" value={selected.facts.analysisKindRef} identifierLabel="Analysis kind reference" />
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
        <dt>Created</dt>
        <dd><RelativeTime timestamp={selected.facts.createdAt} /></dd>
      </dl>
      <SelectedJobDescriptionUpdate
        update={selected.descriptionUpdate}
        actions={actions}
      />
      <SelectedJobSpecification selected={selected} actions={actions} />
    </article>
  );
}

function SelectedJobSpecification({
  selected,
  actions
}: Readonly<{
  selected: SelectedJobDetailsView;
  actions: SelectedJobDetailsPanelProps["actions"];
}>) {
  switch (selected.specification.kind) {
    case "loaded":
      return <label className="column-workspace__field">
        <span>Analysis input</span>
        <textarea readOnly value={selected.specification.specification} />
      </label>;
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
      return <span
        className="column-job-details__loading column-workspace__refresh-symbol--loading"
        role="status"
        aria-label={selected.specification.message}
      >↻</span>;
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
