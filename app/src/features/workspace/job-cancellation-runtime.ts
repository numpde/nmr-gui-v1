import {
  resetJobCancellationForContextChange,
  sameJobCancellationAttempt,
  type JobCancellationPreparing,
  type JobCancellationRunning,
  type JobCancellationSettled,
  type JobCancellationState
} from "./job-cancellation-workflow";

type UnconfirmedWorkflow = Extract<
  JobCancellationState,
  { status: "unconfirmed" }
>;
type InactiveWorkflow = Exclude<JobCancellationState, JobCancellationRunning>;

export type JobCancellationRuntimeState = Readonly<
  | {
      workflow: JobCancellationRunning;
      activeHandoffRunId: number;
    }
  | {
      workflow: InactiveWorkflow;
      activeHandoffRunId?: never;
    }
>;

export function createJobCancellationRuntime(): JobCancellationRuntimeState {
  return { workflow: { status: "idle" } };
}

export function transitionJobCancellationRuntime(
  state: JobCancellationRuntimeState,
  workflow: JobCancellationState
): JobCancellationRuntimeState {
  if (workflow === state.workflow) return state;
  if (state.workflow.status === "running") {
    throw new Error(
      "An active Job-cancellation handoff must settle or reset through its admitted runtime transition."
    );
  }
  return { workflow: requireInactiveWorkflow(workflow) };
}

export function recordJobCancellationHandoff(
  state: JobCancellationRuntimeState,
  preparing: JobCancellationPreparing,
  running: JobCancellationRunning,
  mutationRunId: number
): JobCancellationRuntimeState {
  if (
    state.workflow !== preparing ||
    !sameJobCancellationAttempt(preparing, running) ||
    preparing.resume !== running.resume
  ) return state;
  return {
    workflow: running,
    activeHandoffRunId: mutationRunId
  };
}

export function recordJobCancellationSettled(
  state: JobCancellationRuntimeState,
  running: JobCancellationRunning,
  outcome: JobCancellationSettled,
  mutationRunId: number
): JobCancellationRuntimeState {
  if (
    state.workflow !== running ||
    state.activeHandoffRunId !== mutationRunId ||
    !sameJobCancellationAttempt(running, outcome)
  ) return state;
  return { workflow: outcome };
}

export function stopWaitingForJobCancellationRuntime(
  state: JobCancellationRuntimeState,
  running: JobCancellationRunning,
  stopped: UnconfirmedWorkflow
): JobCancellationRuntimeState {
  const mutationRunId = state.activeHandoffRunId;
  if (
    state.workflow !== running ||
    mutationRunId === undefined ||
    !sameJobCancellationAttempt(running, stopped)
  ) return state;
  return { workflow: stopped };
}

export function resetJobCancellationRuntimeForContext(
  state: JobCancellationRuntimeState
): JobCancellationRuntimeState {
  const workflow = requireInactiveWorkflow(
    resetJobCancellationForContextChange(state.workflow)
  );
  return { workflow };
}

function requireInactiveWorkflow(
  workflow: JobCancellationState
): InactiveWorkflow {
  if (workflow.status === "running") {
    throw new Error(
      "Job-cancellation running state requires an admitted request handoff."
    );
  }
  return workflow;
}
