import {
  resetJobCancellationForContextChange,
  sameJobCancellationAttempt,
  type JobCancellationPreparing,
  type JobCancellationRunning,
  type JobCancellationSettled,
  type JobCancellationState
} from "./job-cancellation-workflow";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";

type UnconfirmedWorkflow = Extract<
  JobCancellationState,
  { status: "unconfirmed" }
>;
type InactiveWorkflow = Exclude<JobCancellationState, JobCancellationRunning>;

/** Apply an ordinary cancellation transition outside an active request handoff. */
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

/** Admit the exact preparing attempt as the active handed-off request. */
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

/** Settle only the exact active cancellation attempt. */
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

/** Move only the exact active request into unknown-outcome recovery. */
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

/** Interrupt the current context without discarding an active unknown outcome. */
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

export type JobCancellationController =
  PublishedStateController<JobCancellationState> & Readonly<{
    transition: (workflow: JobCancellationState) => JobCancellationState;
    recordHandoff: (
      preparing: JobCancellationPreparing,
      running: JobCancellationRunning
    ) => JobCancellationState;
    recordSettled: (
      running: JobCancellationRunning,
      outcome: JobCancellationSettled
    ) => JobCancellationState;
    stopWaiting: (
      running: JobCancellationRunning,
      stopped: UnconfirmedWorkflow
    ) => JobCancellationState;
    resetForContext: () => JobCancellationState;
  }>;

/**
 * Own one cancellation runtime outside React.
 *
 * Workflow and admission policy remain pure. This controller owns publication
 * and the identity-guarded transitions around the request handoff, so a later
 * React adapter can subscribe without becoming the cancellation state owner.
 */
export function createJobCancellationController(
  initial: JobCancellationState = { status: "idle" }
): JobCancellationController {
  const state = createPublishedStateController(initial);
  const transition = (workflow: JobCancellationState) =>
    state.revise((current) =>
      transitionJobCancellationRuntime(current, workflow)
    );
  const recordHandoff = (
    preparing: JobCancellationPreparing,
    running: JobCancellationRunning
  ) => state.revise((current) =>
    recordJobCancellationHandoff(current, preparing, running)
  );
  const recordSettled = (
    running: JobCancellationRunning,
    outcome: JobCancellationSettled
  ) => state.revise((current) =>
    recordJobCancellationSettled(current, running, outcome)
  );
  const stopWaiting = (
    running: JobCancellationRunning,
    stopped: UnconfirmedWorkflow
  ) => state.revise((current) =>
    stopWaitingForJobCancellationRuntime(current, running, stopped)
  );
  const resetForContext = () => state.revise(
    resetJobCancellationRuntimeForContext
  );

  return Object.freeze({
    ...state,
    transition,
    recordHandoff,
    recordSettled,
    stopWaiting,
    resetForContext
  });
}
