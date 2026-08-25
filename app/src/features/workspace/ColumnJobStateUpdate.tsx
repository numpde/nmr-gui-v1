import type {
  JobStateUpdateActions,
  JobStateUpdatePanelModel
} from "./job-state-update-panel-model";
import type { JobAdmissionState } from "../../api/job-state";
import { ColumnSymbolButton } from "./ColumnSymbolButton";
import type { SelectedJobManualReadStatus } from "./workspace-view";
import { selectedJobManualReadAction } from "./selected-job-manual-read-action";

export function ColumnJobStateUpdate({
  model,
  actions,
  manualReadStatus,
  retainedDesiredState
}: Readonly<{
  model: JobStateUpdatePanelModel;
  actions: JobStateUpdateActions;
  manualReadStatus: SelectedJobManualReadStatus;
  retainedDesiredState?: JobAdmissionState;
}>) {
  if (model.kind === "hidden") {
    return retainedDesiredState === undefined ? null : (
      <section
        className="column-job-state-update"
        aria-label="Job admission state"
      >
        <div className="column-workspace__actions">
          <JobStateActionButton
            desiredState={retainedDesiredState}
            blocked
          />
        </div>
      </section>
    );
  }
  if (model.kind === "failed") {
    return <section
      className="column-job-state-update"
      aria-label="Job admission state"
    >
      <p role="alert">{model.recovery.message}</p>
      <div className="column-workspace__actions">
        <button type="button" onClick={() => actions.onDiscard(model.recovery)}>
          Dismiss
        </button>
      </div>
    </section>;
  }

  const desiredState = model.kind === "action"
    ? model.desiredState
    : model.kind === "unconfirmed"
      ? model.desiredState
      : model.operation.desiredState;
  const refreshCandidate = model.kind === "unconfirmed"
    ? model.refreshCandidate
    : undefined;
  const refreshAction = selectedJobManualReadAction(manualReadStatus, {
    blocked: false,
    busy: false
  });
  return <section
    className="column-job-state-update"
    aria-label="Job admission state"
  >
    {desiredState === undefined ? null : (
      <div className="column-workspace__actions">
        {model.kind === "action" ? (
          <JobStateActionButton
            desiredState={desiredState}
            onClick={() => actions.onUpdate(model.candidate)}
          />
        ) : model.kind === "unconfirmed" ? (
          <JobStateActionButton
            desiredState={desiredState}
            blocked
            aria-describedby="column-job-state-update-unconfirmed"
          />
        ) : (
          <JobStateActionButton desiredState={desiredState} busy />
        )}
      </div>
    )}
    {model.kind === "unconfirmed" ? <>
      <p id="column-job-state-update-unconfirmed" role="alert">
        {refreshCandidate === undefined
          ? "The job state may already have changed. Select the affected job, then refresh it before changing its state again."
          : "The job state may already have changed. Refresh this job before changing its state again."}
      </p>
      <div className="column-workspace__actions">
        {refreshCandidate === undefined ? null : (
          <button
            type="button"
            disabled={refreshAction.blocked}
            aria-busy={refreshAction.busy}
            onClick={() => actions.onRefresh(refreshCandidate)}
          >
            Refresh Job
          </button>
        )}
        <button type="button" onClick={() => actions.onDiscard(model.recovery)}>
          Forget unresolved Job state change
        </button>
      </div>
    </> : null}
  </section>;
}

function JobStateActionButton({
  desiredState,
  blocked = false,
  busy = false,
  onClick,
  "aria-describedby": ariaDescribedBy
}: Readonly<{
  desiredState: "open" | "closed";
  blocked?: boolean;
  busy?: boolean;
  onClick?: () => void;
  "aria-describedby"?: string;
}>) {
  const shared = {
    label: jobStateActionLabel(desiredState),
    symbol: <JobStateActionIcon desiredState={desiredState} />,
    disabled: false,
    ...(ariaDescribedBy === undefined
      ? {}
      : { "aria-describedby": ariaDescribedBy })
  } as const;
  const admission = blocked
    ? { blocked: true, busy } as const
    : onClick === undefined
      ? { busy: true } as const
      : { busy, onClick } as const;
  return <ColumnSymbolButton {...shared} {...admission} />;
}

function JobStateActionIcon({
  desiredState
}: Readonly<{ desiredState: "open" | "closed" }>) {
  return desiredState === "closed" ? (
    <svg viewBox="0 0 24 24">
      <path d="M8 5v14M16 5v14" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24">
      <path d="m8 5 11 7-11 7z" />
    </svg>
  );
}

function jobStateActionLabel(
  desiredState: JobAdmissionState
): "Pause Job" | "Resume Job" {
  return desiredState === "closed" ? "Pause Job" : "Resume Job";
}
