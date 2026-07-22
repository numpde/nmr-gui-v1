import {
  discardJobDescriptionUpdateRecovery,
  resetJobDescriptionUpdateForContextChange,
  sameJobDescriptionUpdateAttempt,
  type JobDescriptionUpdateState
} from "./job-description-update-workflow";
type Preparing = Extract<JobDescriptionUpdateState, { status: "preparing" }>;
type Running = Extract<JobDescriptionUpdateState, { status: "running" }>;
type NotTracked = Extract<JobDescriptionUpdateState, { status: "not-tracked" }>;
type BeforeHandoffOutcome = Extract<
  JobDescriptionUpdateState,
  { status: "invalid" | "unconfirmed" }
>;
type Settled = Extract<
  JobDescriptionUpdateState,
  { status: "saved" | "invalid" | "unconfirmed" }
>;
type Observable = Extract<
  JobDescriptionUpdateState,
  { status: "saved" | "unconfirmed" }
>;
type Observed = Extract<JobDescriptionUpdateState, { status: "observed" }>;
type Inactive = Exclude<JobDescriptionUpdateState, Running>;

export function transitionJobDescriptionUpdateRuntime(
  state: JobDescriptionUpdateState,
  workflow: JobDescriptionUpdateState
): JobDescriptionUpdateState {
  if (workflow === state) return state;
  if (state.status === "running") {
    throw new Error(
      "An active Job-description handoff must settle or reset through its admitted runtime transition."
    );
  }
  return requireInactiveWorkflow(workflow);
}

export function endJobDescriptionUpdateBeforeHandoff(
  state: JobDescriptionUpdateState,
  preparing: Preparing,
  outcome: BeforeHandoffOutcome
): JobDescriptionUpdateState {
  if (
    state !== preparing ||
    !outcomeMatchesPreparingAttempt(preparing, outcome)
  ) return state;
  return transitionJobDescriptionUpdateRuntime(state, outcome);
}

export function recordJobDescriptionUpdateHandoff(
  state: JobDescriptionUpdateState,
  preparing: Preparing,
  running: Running
): JobDescriptionUpdateState {
  if (
    state !== preparing ||
    !sameJobDescriptionUpdateAttempt(preparing, running) ||
    preparing.retryAnchorMessage !== running.retryAnchorMessage
  ) return state;
  return running;
}

export function recordJobDescriptionUpdateSettled(
  state: JobDescriptionUpdateState,
  running: Running,
  outcome: Settled
): JobDescriptionUpdateState {
  if (
    state !== running ||
    !outcomeMatchesRunningAttempt(running, outcome)
  ) return state;
  return requireInactiveWorkflow(outcome);
}

export function resetJobDescriptionUpdateRuntimeForContext(
  state: JobDescriptionUpdateState,
  reason: "credential-change" | "origin-change"
): JobDescriptionUpdateState {
  return requireInactiveWorkflow(
    resetJobDescriptionUpdateForContextChange(state, reason)
  );
}

export function reconcileJobDescriptionUpdateObservation(
  state: JobDescriptionUpdateState,
  candidate: Observable,
  observed: Observable | Observed
): JobDescriptionUpdateState {
  if (state !== candidate || observed === candidate) return state;
  if (observed.status !== "observed" || observed.jobRef !== candidate.jobRef) {
    return state;
  }
  return observed;
}

export function discardJobDescriptionUpdateRecoveryRuntime(
  state: JobDescriptionUpdateState,
  candidate: NotTracked
): JobDescriptionUpdateState {
  if (state !== candidate) return state;
  return requireInactiveWorkflow(discardJobDescriptionUpdateRecovery(candidate));
}

function outcomeMatchesRunningAttempt(
  running: Running,
  outcome: Settled
): boolean {
  if (outcome.status === "saved") {
    return outcome.jobRef === running.jobRef &&
      outcome.description === running.description;
  }
  if (outcome.status === "invalid") {
    return running.retryAnchorMessage === undefined &&
      outcome.jobRef === running.jobRef &&
      outcome.attemptedDescription === running.description;
  }
  return outcome.status === "unconfirmed" &&
    sameJobDescriptionUpdateAttempt(running, outcome);
}

function outcomeMatchesPreparingAttempt(
  preparing: Preparing,
  outcome: BeforeHandoffOutcome
): boolean {
  if (outcome.status === "invalid") {
    return preparing.retryAnchorMessage === undefined &&
      outcome.jobRef === preparing.jobRef &&
      outcome.attemptedDescription === preparing.description;
  }
  return preparing.retryAnchorMessage !== undefined &&
    sameJobDescriptionUpdateAttempt(preparing, outcome);
}

function requireInactiveWorkflow(
  workflow: JobDescriptionUpdateState
): Inactive {
  if (workflow.status === "running") {
    throw new Error(
      "Job-description running state requires an admitted request handoff."
    );
  }
  return workflow;
}
