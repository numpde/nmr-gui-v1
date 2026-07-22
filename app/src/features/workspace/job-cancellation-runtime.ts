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

export function transitionJobCancellationRuntime(
  state: JobCancellationState,
  workflow: JobCancellationState
): JobCancellationState {
  if (workflow === state) return state;
  if (state.status === "running") {
    throw new Error(
      "An active Job-cancellation handoff must settle or reset through its admitted runtime transition."
    );
  }
  return requireInactiveWorkflow(workflow);
}

export function recordJobCancellationHandoff(
  state: JobCancellationState,
  preparing: JobCancellationPreparing,
  running: JobCancellationRunning
): JobCancellationState {
  if (
    state !== preparing ||
    !sameJobCancellationAttempt(preparing, running) ||
    preparing.resume !== running.resume
  ) return state;
  return running;
}

export function recordJobCancellationSettled(
  state: JobCancellationState,
  running: JobCancellationRunning,
  outcome: JobCancellationSettled
): JobCancellationState {
  if (
    state !== running ||
    !sameJobCancellationAttempt(running, outcome)
  ) return state;
  return outcome;
}

export function stopWaitingForJobCancellationRuntime(
  state: JobCancellationState,
  running: JobCancellationRunning,
  stopped: UnconfirmedWorkflow
): JobCancellationState {
  if (
    state !== running ||
    !sameJobCancellationAttempt(running, stopped)
  ) return state;
  return stopped;
}

export function resetJobCancellationRuntimeForContext(
  state: JobCancellationState
): JobCancellationState {
  return requireInactiveWorkflow(resetJobCancellationForContextChange(state));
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
