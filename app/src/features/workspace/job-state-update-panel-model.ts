import {
  nextJobAdmissionState,
  type JobAdmissionState
} from "../../api/job-state";
import {
  jobStateUpdateMatchesResource,
  type JobStateUpdateDismissible,
  type JobStateUpdatePreparing,
  type JobStateUpdateRunning,
  type JobStateUpdateState
} from "./job-state-update-workflow";
import type { SelectedJob } from "./selected-job-state";

export type JobStateUpdateActions = Readonly<{
  onUpdate: (candidate: SelectedJob) => void;
  onRefresh: (candidate: SelectedJob) => void;
  onCancelPreparation: (candidate: JobStateUpdatePreparing) => void;
  onStopWaiting: (candidate: JobStateUpdateRunning) => void;
  onDiscard: (candidate: JobStateUpdateDismissible) => void;
}>;

export type JobStateUpdateBinding = Readonly<{
  blocked?: boolean;
  model: JobStateUpdatePanelModel;
  actions: JobStateUpdateActions;
}>;

export type JobStateUpdatePanelModel =
  | Readonly<{ kind: "hidden" }>
  | Readonly<{
      kind: "action";
      candidate: SelectedJob;
      desiredState: JobAdmissionState;
    }>
  | Readonly<{
      kind: "preparing";
      operation: JobStateUpdatePreparing;
    }>
  | Readonly<{
      kind: "running";
      operation: JobStateUpdateRunning;
    }>
  | Readonly<{
      kind: "unconfirmed";
      recovery: Extract<JobStateUpdateDismissible, { status: "unconfirmed" }>;
      refreshCandidate: SelectedJob | undefined;
      desiredState: JobAdmissionState | undefined;
    }>
  | Readonly<{
      kind: "failed";
      recovery: Extract<JobStateUpdateDismissible, { status: "failed" }>;
      candidate: SelectedJob | undefined;
      desiredState: JobAdmissionState | undefined;
    }>;

export function jobStateUpdatePanelModel(
  state: JobStateUpdateState,
  selectedJob: SelectedJob | undefined
): JobStateUpdatePanelModel {
  const current = selectedJob?.observation === "current"
    ? selectedJob
    : undefined;
  if (
    state.status !== "idle" &&
    current !== undefined &&
    !jobStateUpdateMatchesResource(state, {
      apiOrigin: current.target.scope.apiOrigin,
      projectRef: current.target.scope.projectRef,
      jobRef: current.target.selection
    })
  ) return { kind: "hidden" };

  switch (state.status) {
    case "preparing":
      return { kind: "preparing", operation: state };
    case "running":
      return { kind: "running", operation: state };
    case "unconfirmed": {
      const desiredState = nextJobAdmissionState(state.expectedJob.state);
      return {
        kind: "unconfirmed",
        recovery: state,
        refreshCandidate: current,
        desiredState
      };
    }
    case "failed":
      return {
        kind: "failed",
        recovery: state,
        candidate: current,
        desiredState: current === undefined
          ? undefined
          : nextJobAdmissionState(current.snapshot.state)
      };
    case "idle": {
      if (current === undefined) return { kind: "hidden" };
      const desiredState = nextJobAdmissionState(current.snapshot.state);
      return desiredState === undefined
        ? { kind: "hidden" }
        : { kind: "action", candidate: current, desiredState };
    }
  }
}
