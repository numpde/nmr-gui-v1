import type { JobDescription } from "../../api/job-description";
import type { JobRef } from "../../api/job-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";

export type JobDescriptionUpdateAttempt = Readonly<{
  apiOrigin: string;
  actorRef: PrincipalRef;
  projectRef: ProjectRef;
  jobRef: JobRef;
  description: JobDescription;
}>;

export type JobDescriptionUpdateTarget = Omit<
  JobDescriptionUpdateAttempt,
  "description"
>;

export type JobDescriptionUpdateState =
  | { status: "idle" }
  | ({
      status: "preparing";
      retryAnchorMessage?: string;
    } & JobDescriptionUpdateAttempt)
  | ({
      status: "running";
      retryAnchorMessage?: string;
    } & JobDescriptionUpdateAttempt)
  | { status: "saved"; jobRef: JobRef; description: JobDescription }
  | { status: "observed"; jobRef: JobRef; message: string }
  | {
      status: "invalid";
      jobRef: JobRef;
      attemptedDescription: string;
      message: string;
    }
  | ({ status: "unconfirmed"; message: string } & JobDescriptionUpdateAttempt)
  | ({ status: "not-tracked"; message: string } & JobDescriptionUpdateAttempt);

export type JobDescriptionUpdatePreparing = Extract<
  JobDescriptionUpdateState,
  { status: "preparing" }
>;
export type JobDescriptionUpdateRunning = Extract<
  JobDescriptionUpdateState,
  { status: "running" }
>;
export type JobDescriptionUpdateNotTracked = Extract<
  JobDescriptionUpdateState,
  { status: "not-tracked" }
>;
export type JobDescriptionUpdateBeforeHandoffOutcome = Extract<
  JobDescriptionUpdateState,
  { status: "invalid" | "unconfirmed" }
>;
export type JobDescriptionUpdateSettled = Extract<
  JobDescriptionUpdateState,
  { status: "saved" | "invalid" | "unconfirmed" }
>;
export type JobDescriptionUpdateObservable = Extract<
  JobDescriptionUpdateState,
  { status: "saved" | "unconfirmed" }
>;
export type JobDescriptionUpdateObserved = Extract<
  JobDescriptionUpdateState,
  { status: "observed" }
>;
export type JobDescriptionRecovery = Extract<
  JobDescriptionUpdateState,
  { status: "unconfirmed" | "not-tracked" }
>;

type Idle = Extract<JobDescriptionUpdateState, { status: "idle" }>;
type Saved = Extract<JobDescriptionUpdateState, { status: "saved" }>;
type Invalid = Extract<JobDescriptionUpdateState, { status: "invalid" }>;
type Unconfirmed = Extract<
  JobDescriptionUpdateState,
  { status: "unconfirmed" }
>;
type Inactive = Exclude<JobDescriptionUpdateState, JobDescriptionUpdateRunning>;

type JobDescriptionContextChangeReason =
  | "credential-change"
  | "origin-change";

export function prepareJobDescriptionUpdate(
  attempt: JobDescriptionUpdateAttempt,
  retryAnchor: Unconfirmed | null
): JobDescriptionUpdatePreparing {
  if (
    retryAnchor !== null &&
    !sameJobDescriptionUpdateAttempt(retryAnchor, attempt)
  ) {
    throw new Error(
      "Job-description retry preparation must preserve the exact attempt."
    );
  }
  return {
    ...attempt,
    status: "preparing",
    ...(retryAnchor === null
      ? {}
      : { retryAnchorMessage: retryAnchor.message })
  };
}

export function handOffJobDescriptionUpdate(
  candidate: JobDescriptionUpdatePreparing
): JobDescriptionUpdateRunning {
  return {
    status: "running",
    apiOrigin: candidate.apiOrigin,
    actorRef: candidate.actorRef,
    projectRef: candidate.projectRef,
    jobRef: candidate.jobRef,
    description: candidate.description,
    ...(candidate.retryAnchorMessage === undefined
      ? {}
      : { retryAnchorMessage: candidate.retryAnchorMessage })
  };
}

export function failJobDescriptionUpdateBeforeHandoff(
  candidate: JobDescriptionUpdatePreparing,
  message: string
): Invalid | Unconfirmed {
  return candidate.retryAnchorMessage === undefined
    ? {
        status: "invalid",
        jobRef: candidate.jobRef,
        attemptedDescription: candidate.description,
        message
      }
    : {
        status: "unconfirmed",
        apiOrigin: candidate.apiOrigin,
        actorRef: candidate.actorRef,
        projectRef: candidate.projectRef,
        jobRef: candidate.jobRef,
        description: candidate.description,
        message: `${message} The earlier description outcome remains unconfirmed.`
      };
}

export function recordJobDescriptionUpdateSuccess(
  running: JobDescriptionUpdateRunning,
  description: JobDescription
): Saved {
  return { status: "saved", jobRef: running.jobRef, description };
}

export function recordJobDescriptionUpdateRejection(
  running: JobDescriptionUpdateRunning,
  httpStatus: number,
  summary: string
): Invalid | Unconfirmed {
  return running.retryAnchorMessage === undefined
    ? {
        status: "invalid",
        jobRef: running.jobRef,
        attemptedDescription: running.description,
        message: `Description was not changed (${httpStatus}): ${summary}`
      }
    : {
        status: "unconfirmed",
        apiOrigin: running.apiOrigin,
        actorRef: running.actorRef,
        projectRef: running.projectRef,
        jobRef: running.jobRef,
        description: running.description,
        message: `The retry was rejected (${httpStatus}): ${summary}. The earlier description outcome remains unconfirmed.`
      };
}

export function recordUnconfirmedJobDescriptionUpdate(
  running: JobDescriptionUpdateRunning,
  message: string
): Unconfirmed {
  return {
    status: "unconfirmed",
    apiOrigin: running.apiOrigin,
    actorRef: running.actorRef,
    projectRef: running.projectRef,
    jobRef: running.jobRef,
    description: running.description,
    message
  };
}

export function observeJobDescriptionUpdate(
  state: JobDescriptionUpdateObservable,
  target: JobDescriptionUpdateTarget,
  description: JobDescription
): JobDescriptionUpdateObservable | JobDescriptionUpdateObserved {
  const jobRef = target.jobRef;
  if (state.jobRef !== jobRef) return state;
  if (state.status === "unconfirmed") {
    if (!jobDescriptionUpdateMatchesTarget(state, target)) return state;
    if (state.description !== description) return state;
    return {
      status: "observed",
      jobRef,
      message: "The requested description is now current."
    };
  }
  if (state.description === description) return state;
  return {
    status: "observed",
    jobRef,
    message: "The current description differs from the requested update."
  };
}

export function jobDescriptionUpdateNeedsResolution(
  state: JobDescriptionUpdateState
): boolean {
  return state.status === "running" || state.status === "unconfirmed";
}

export function jobDescriptionUpdateHasTabLocalRecovery(
  state: JobDescriptionUpdateState
): boolean {
  return jobDescriptionUpdateNeedsResolution(state) ||
    state.status === "not-tracked" ||
    (state.status === "preparing" && state.retryAnchorMessage !== undefined);
}

export function jobDescriptionUpdateLocksContext(
  state: JobDescriptionUpdateState
): boolean {
  return state.status === "preparing" ||
    jobDescriptionUpdateNeedsResolution(state);
}

export function resetJobDescriptionUpdateForContextChange(
  state: JobDescriptionUpdateState,
  reason: JobDescriptionContextChangeReason
): JobDescriptionUpdateState {
  if (state.status === "unconfirmed" || state.status === "not-tracked") {
    return state;
  }
  if (state.status === "preparing") {
    return cancelJobDescriptionUpdatePreparation(state);
  }
  if (state.status !== "running") return { status: "idle" };
  return {
    status: "unconfirmed",
    apiOrigin: state.apiOrigin,
    actorRef: state.actorRef,
    projectRef: state.projectRef,
    jobRef: state.jobRef,
    description: state.description,
    message: reason === "origin-change"
      ? "The API may have received the description update before the API origin changed. The description may already have changed."
      : "The API may have received the description update before the signing credential changed. The description may already have changed."
  };
}

export function cancelJobDescriptionUpdatePreparation(
  state: JobDescriptionUpdateState
): JobDescriptionUpdateState {
  if (state.status !== "preparing") return state;
  return state.retryAnchorMessage === undefined
    ? { status: "idle" }
    : {
        status: "unconfirmed",
        apiOrigin: state.apiOrigin,
        actorRef: state.actorRef,
        projectRef: state.projectRef,
        jobRef: state.jobRef,
        description: state.description,
        message: state.retryAnchorMessage
      };
}

export function discardJobDescriptionUpdateRecovery(
  _state: JobDescriptionUpdateNotTracked
): Idle {
  return { status: "idle" };
}

export function stopTrackingJobDescriptionUpdate(
  state: Unconfirmed
): JobDescriptionUpdateNotTracked {
  return {
    ...state,
    status: "not-tracked",
    message:
      "Automatic recovery is paused. The description update may still have been applied."
  };
}

export function resumeTrackingJobDescriptionUpdate(
  state: JobDescriptionUpdateNotTracked,
  target: JobDescriptionUpdateTarget | null
): Unconfirmed | JobDescriptionUpdateNotTracked {
  return jobDescriptionUpdateMatchesTarget(state, target)
    ? {
        ...state,
        status: "unconfirmed",
        message:
          "The earlier description update remains unconfirmed. Retry the exact value or refresh jobs."
      }
    : state;
}

export function jobDescriptionUpdateMatchesTarget(
  attempt: JobDescriptionUpdateAttempt,
  target: JobDescriptionUpdateTarget | null
): boolean {
  return target !== null &&
    attempt.apiOrigin === target.apiOrigin &&
    attempt.actorRef === target.actorRef &&
    attempt.projectRef === target.projectRef &&
    attempt.jobRef === target.jobRef;
}

export function sameJobDescriptionUpdateAttempt(
  left: JobDescriptionUpdateAttempt,
  right: JobDescriptionUpdateAttempt
): boolean {
  return left.apiOrigin === right.apiOrigin &&
    left.actorRef === right.actorRef &&
    left.projectRef === right.projectRef &&
    left.jobRef === right.jobRef &&
    left.description === right.description;
}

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
  preparing: JobDescriptionUpdatePreparing,
  outcome: JobDescriptionUpdateBeforeHandoffOutcome
): JobDescriptionUpdateState {
  if (
    state !== preparing ||
    !outcomeMatchesPreparingAttempt(preparing, outcome)
  ) return state;
  return transitionJobDescriptionUpdateRuntime(state, outcome);
}

export function recordJobDescriptionUpdateHandoff(
  state: JobDescriptionUpdateState,
  preparing: JobDescriptionUpdatePreparing,
  running: JobDescriptionUpdateRunning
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
  running: JobDescriptionUpdateRunning,
  outcome: JobDescriptionUpdateSettled
): JobDescriptionUpdateState {
  if (
    state !== running ||
    !outcomeMatchesRunningAttempt(running, outcome)
  ) return state;
  return requireInactiveWorkflow(outcome);
}

export function resetJobDescriptionUpdateRuntimeForContext(
  state: JobDescriptionUpdateState,
  reason: JobDescriptionContextChangeReason
): JobDescriptionUpdateState {
  return requireInactiveWorkflow(
    resetJobDescriptionUpdateForContextChange(state, reason)
  );
}

export function reconcileJobDescriptionUpdateObservation(
  state: JobDescriptionUpdateState,
  candidate: JobDescriptionUpdateObservable,
  observed: JobDescriptionUpdateObservable | JobDescriptionUpdateObserved
): JobDescriptionUpdateState {
  if (state !== candidate || observed === candidate) return state;
  if (observed.status !== "observed" || observed.jobRef !== candidate.jobRef) {
    return state;
  }
  return observed;
}

export function discardJobDescriptionUpdateRecoveryRuntime(
  state: JobDescriptionUpdateState,
  candidate: JobDescriptionUpdateNotTracked
): JobDescriptionUpdateState {
  if (state !== candidate) return state;
  return requireInactiveWorkflow(discardJobDescriptionUpdateRecovery(candidate));
}

function outcomeMatchesRunningAttempt(
  running: JobDescriptionUpdateRunning,
  outcome: JobDescriptionUpdateSettled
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
  preparing: JobDescriptionUpdatePreparing,
  outcome: JobDescriptionUpdateBeforeHandoffOutcome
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

export type JobDescriptionUpdateController =
  PublishedStateController<JobDescriptionUpdateState> & Readonly<{
    transition: (workflow: JobDescriptionUpdateState) =>
      JobDescriptionUpdateState;
    endBeforeHandoff: (
      preparing: JobDescriptionUpdatePreparing,
      outcome: JobDescriptionUpdateBeforeHandoffOutcome
    ) => JobDescriptionUpdateState;
    recordHandoff: (
      preparing: JobDescriptionUpdatePreparing,
      running: JobDescriptionUpdateRunning
    ) => JobDescriptionUpdateState;
    recordSettled: (
      running: JobDescriptionUpdateRunning,
      outcome: JobDescriptionUpdateSettled
    ) => JobDescriptionUpdateState;
    resetForContext: (reason: JobDescriptionContextChangeReason) =>
      JobDescriptionUpdateState;
    reconcileObservation: (
      candidate: JobDescriptionUpdateObservable,
      observed: JobDescriptionUpdateObservable | JobDescriptionUpdateObserved
    ) => JobDescriptionUpdateState;
    discardRecovery: (candidate: JobDescriptionUpdateNotTracked) =>
      JobDescriptionUpdateState;
  }>;

/** Own Job-description workflow publication and request-handoff transitions. */
export function createJobDescriptionUpdateController(
  initial: JobDescriptionUpdateState = { status: "idle" }
): JobDescriptionUpdateController {
  const state = createPublishedStateController(initial);
  const transition = (workflow: JobDescriptionUpdateState) =>
    state.revise((current) =>
      transitionJobDescriptionUpdateRuntime(current, workflow)
    );
  const endBeforeHandoff = (
    preparing: JobDescriptionUpdatePreparing,
    outcome: JobDescriptionUpdateBeforeHandoffOutcome
  ) => state.revise((current) =>
    endJobDescriptionUpdateBeforeHandoff(current, preparing, outcome)
  );
  const recordHandoff = (
    preparing: JobDescriptionUpdatePreparing,
    running: JobDescriptionUpdateRunning
  ) => state.revise((current) =>
    recordJobDescriptionUpdateHandoff(current, preparing, running)
  );
  const recordSettled = (
    running: JobDescriptionUpdateRunning,
    outcome: JobDescriptionUpdateSettled
  ) => state.revise((current) =>
    recordJobDescriptionUpdateSettled(current, running, outcome)
  );
  const resetForContext = (reason: JobDescriptionContextChangeReason) =>
    state.revise((current) =>
      resetJobDescriptionUpdateRuntimeForContext(current, reason)
    );
  const reconcileObservation = (
    candidate: JobDescriptionUpdateObservable,
    observed: JobDescriptionUpdateObservable | JobDescriptionUpdateObserved
  ) => state.revise((current) =>
    reconcileJobDescriptionUpdateObservation(current, candidate, observed)
  );
  const discardRecovery = (candidate: JobDescriptionUpdateNotTracked) =>
    state.revise((current) =>
      discardJobDescriptionUpdateRecoveryRuntime(current, candidate)
    );

  return Object.freeze({
    ...state,
    transition,
    endBeforeHandoff,
    recordHandoff,
    recordSettled,
    resetForContext,
    reconcileObservation,
    discardRecovery
  });
}
