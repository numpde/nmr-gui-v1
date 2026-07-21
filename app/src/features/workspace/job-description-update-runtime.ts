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

export type JobDescriptionUpdateRuntimeState = Readonly<
  | {
      workflow: Running;
      activeHandoffRunId: number;
    }
  | {
      workflow: Inactive;
      activeHandoffRunId?: never;
    }
>;

export function createJobDescriptionUpdateRuntime():
  JobDescriptionUpdateRuntimeState {
  return { workflow: { status: "idle" } };
}

export function transitionJobDescriptionUpdateRuntime(
  state: JobDescriptionUpdateRuntimeState,
  workflow: JobDescriptionUpdateState
): JobDescriptionUpdateRuntimeState {
  if (workflow === state.workflow) return state;
  if (state.workflow.status === "running") {
    throw new Error(
      "An active Job-description handoff must settle or reset through its admitted runtime transition."
    );
  }
  return { workflow: requireInactiveWorkflow(workflow) };
}

export function endJobDescriptionUpdateBeforeHandoff(
  state: JobDescriptionUpdateRuntimeState,
  preparing: Preparing,
  outcome: BeforeHandoffOutcome
): JobDescriptionUpdateRuntimeState {
  if (
    state.workflow !== preparing ||
    !outcomeMatchesPreparingAttempt(preparing, outcome)
  ) return state;
  return transitionJobDescriptionUpdateRuntime(state, outcome);
}

export function recordJobDescriptionUpdateHandoff(
  state: JobDescriptionUpdateRuntimeState,
  preparing: Preparing,
  running: Running,
  mutationRunId: number
): JobDescriptionUpdateRuntimeState {
  if (
    state.workflow !== preparing ||
    !sameJobDescriptionUpdateAttempt(preparing, running) ||
    preparing.retryAnchorMessage !== running.retryAnchorMessage
  ) return state;
  return {
    workflow: running,
    activeHandoffRunId: mutationRunId
  };
}

export function recordJobDescriptionUpdateSettled(
  state: JobDescriptionUpdateRuntimeState,
  running: Running,
  outcome: Settled,
  mutationRunId: number
): JobDescriptionUpdateRuntimeState {
  if (
    state.workflow !== running ||
    state.activeHandoffRunId !== mutationRunId ||
    !outcomeMatchesRunningAttempt(running, outcome)
  ) return state;
  return { workflow: requireInactiveWorkflow(outcome) };
}

export function resetJobDescriptionUpdateRuntimeForContext(
  state: JobDescriptionUpdateRuntimeState,
  reason: "credential-change" | "origin-change"
): JobDescriptionUpdateRuntimeState {
  const workflow = requireInactiveWorkflow(
    resetJobDescriptionUpdateForContextChange(state.workflow, reason)
  );
  return { workflow };
}

export function reconcileJobDescriptionUpdateObservation(
  state: JobDescriptionUpdateRuntimeState,
  candidate: Observable,
  observed: Observable | Observed
): JobDescriptionUpdateRuntimeState {
  if (state.workflow !== candidate || observed === candidate) return state;
  if (observed.status !== "observed" || observed.jobRef !== candidate.jobRef) {
    return state;
  }
  return { workflow: observed };
}

export function discardJobDescriptionUpdateRecoveryRuntime(
  state: JobDescriptionUpdateRuntimeState,
  candidate: NotTracked
): JobDescriptionUpdateRuntimeState {
  if (state.workflow !== candidate) return state;
  const workflow = requireInactiveWorkflow(
    discardJobDescriptionUpdateRecovery(candidate)
  );
  return { workflow };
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
      outcome.jobRef === running.jobRef;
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
      outcome.jobRef === preparing.jobRef;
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
