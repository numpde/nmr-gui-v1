import type { JobAdmissionState } from "../../api/job-state";
import type { ReactNode } from "react";
import {
  jobStateUpdateMatchesResource,
  type JobStateUpdateDismissible,
  type JobStateUpdatePreparing,
  type JobStateUpdateRunning,
  type JobStateUpdateState
} from "./job-state-update-workflow";
import type { SelectedJob } from "./selected-job-state";

export type JobStateUpdatePanelProps = Readonly<{
  state: JobStateUpdateState;
  selectedJob: SelectedJob | undefined;
  actions: Readonly<{
    onUpdate: (candidate: SelectedJob, desiredState: JobAdmissionState) => void;
    onRefresh: (candidate: SelectedJob) => void;
    onCancelPreparation: (candidate: JobStateUpdatePreparing) => void;
    onStopWaiting: (candidate: JobStateUpdateRunning) => void;
    onDiscard: (candidate: JobStateUpdateDismissible) => void;
  }>;
}>;

export function JobStateUpdatePanel({
  state,
  selectedJob,
  actions
}: JobStateUpdatePanelProps) {
  const current = selectedJob?.observation === "current"
    ? selectedJob
    : undefined;
  const stateBelongsToSelection = current !== undefined &&
    state.status !== "idle" &&
    jobStateUpdateMatchesResource(state, {
      apiOrigin: current.target.scope.apiOrigin,
      projectRef: current.target.scope.projectRef,
      jobRef: current.target.selection
    });
  if (
    state.status !== "idle" &&
    current !== undefined &&
    !stateBelongsToSelection
  ) return null;

  if (state.status === "preparing") {
    return <StateUpdateGroup
      status={`Preparing to ${verb(state.desiredState)} the Job.`}
    >
      <button
        type="button"
        className="secondary-button"
        onClick={() => actions.onCancelPreparation(state)}
      >
        Cancel preparation
      </button>
    </StateUpdateGroup>;
  }
  if (state.status === "running") {
    return <StateUpdateGroup
      status={`Waiting for the Job to ${verb(state.desiredState)}.`}
    >
      <button
        type="button"
        className="secondary-button"
        onClick={() => actions.onStopWaiting(state)}
      >
        Stop waiting
      </button>
    </StateUpdateGroup>;
  }
  if (state.status === "unconfirmed") {
    return <StateUpdateGroup alert={state.message}>
      {current === undefined || !stateBelongsToSelection ? null : (
        <button
          type="button"
          className="primary-button"
          onClick={() => actions.onRefresh(current)}
        >
          Refresh Job
        </button>
      )}
      <button
        type="button"
        className="secondary-button"
        onClick={() => actions.onDiscard(state)}
      >
        Discard state-update recovery
      </button>
    </StateUpdateGroup>;
  }
  if (state.status === "preparation-failed" || state.status === "rejected") {
    return <StateUpdateGroup alert={state.message}>
      <button
        type="button"
        className="secondary-button"
        onClick={() => actions.onDiscard(state)}
      >
        Dismiss
      </button>
    </StateUpdateGroup>;
  }
  if (state.status !== "idle") return null;
  if (current === undefined || current.snapshot.state === "cancelled") return null;
  const desiredState = current.snapshot.state === "open" ? "closed" : "open";
  return <div className="workflow-actions">
    <button
      type="button"
      className="secondary-button"
      onClick={() => actions.onUpdate(current, desiredState)}
    >
      {actionLabel(desiredState)}
    </button>
  </div>;
}

function StateUpdateGroup({
  status,
  alert,
  children
}: Readonly<{
  status?: string;
  alert?: string;
  children: ReactNode;
}>) {
  return <section className="job-lifecycle-group" aria-label="Job admission state">
    {status === undefined ? null : <p role="status">{status}</p>}
    {alert === undefined ? null : <p role="alert">{alert}</p>}
    <div className="workflow-actions">{children}</div>
  </section>;
}

function actionLabel(state: JobAdmissionState): "Close Job" | "Reopen Job" {
  return state === "closed" ? "Close Job" : "Reopen Job";
}

function verb(state: JobAdmissionState): "close" | "reopen" {
  return state === "closed" ? "close" : "reopen";
}
