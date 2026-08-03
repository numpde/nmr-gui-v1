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

type PublicStateController = Pick<
  PublishedStateController<JobDescriptionUpdateState>,
  "read" | "subscribe"
>;

export type JobDescriptionUpdateUnconfirmed = Extract<
  JobDescriptionUpdateState,
  { status: "unconfirmed" }
>;
export type JobDescriptionUpdateStartCandidate = Extract<
  JobDescriptionUpdateState,
  { status: "idle" | "saved" | "observed" | "invalid" | "unconfirmed" }
>;
export type JobDescriptionUpdateResolvedCandidate = Exclude<
  JobDescriptionUpdateStartCandidate,
  JobDescriptionUpdateUnconfirmed
>;
export type JobDescriptionUpdateFeedbackCandidate = Extract<
  JobDescriptionUpdateState,
  { status: "saved" | "observed" | "invalid" }
>;
export type JobDescriptionUpdateSettlementEvidence =
  | Readonly<{ kind: "success"; description: JobDescription }>
  | Readonly<{ kind: "rejected"; httpStatus: number; summary: string }>
  | Readonly<{ kind: "unconfirmed"; message: string }>;

function frozenState(state: JobDescriptionUpdateState): JobDescriptionUpdateState {
  return Object.freeze(state);
}

function rejectActiveInitialState(initial: JobDescriptionUpdateState) {
  if (initial.status === "preparing" || initial.status === "running") {
    throw new Error(
      `Job-description update cannot start with an active ${initial.status} state.`
    );
  }
}

export type JobDescriptionUpdateController = PublicStateController & Readonly<{
  recordRetryMismatch: (candidate: JobDescriptionUpdateUnconfirmed, message: string) => JobDescriptionUpdateUnconfirmed | undefined;
  recordInvalidInput: (candidate: JobDescriptionUpdateResolvedCandidate, evidence: Readonly<{ jobRef: JobRef; attemptedDescription: string; message: string }>) => Extract<JobDescriptionUpdateState, { status: "invalid" }> | undefined;
  clearResolved: (candidate: JobDescriptionUpdateFeedbackCandidate) => Readonly<{ status: "idle" }> | undefined;
  beginPreparation: (candidate: JobDescriptionUpdateStartCandidate, attempt: JobDescriptionUpdateAttempt) => JobDescriptionUpdatePreparing | undefined;
  recordPreparationFailure: (candidate: JobDescriptionUpdatePreparing, message: string) => JobDescriptionUpdateBeforeHandoffOutcome | undefined;
  cancelPreparation: (candidate: JobDescriptionUpdatePreparing) => Extract<JobDescriptionUpdateState, { status: "idle" | "unconfirmed" }> | undefined;
  recordHandoff: (candidate: JobDescriptionUpdatePreparing) => JobDescriptionUpdateRunning | undefined;
  recordResult: (candidate: JobDescriptionUpdateRunning, evidence: JobDescriptionUpdateSettlementEvidence) => JobDescriptionUpdateSettled | undefined;
  stopTracking: (candidate: JobDescriptionUpdateUnconfirmed) => JobDescriptionUpdateNotTracked | undefined;
  resumeTracking: (candidate: JobDescriptionUpdateNotTracked, target: JobDescriptionUpdateTarget | null) => JobDescriptionUpdateUnconfirmed | undefined;
  discardRecovery: (candidate: JobDescriptionUpdateNotTracked) => Readonly<{ status: "idle" }> | undefined;
  reconcileObservation: (candidate: JobDescriptionUpdateObservable, target: JobDescriptionUpdateTarget, description: JobDescription) => JobDescriptionUpdateObserved | undefined;
  clearResolvedFeedback: () => JobDescriptionUpdateState;
  resetForContext: (reason: JobDescriptionContextChangeReason) => JobDescriptionUpdateState;
}>;

/** Own Job-description workflow publication and every request lifecycle transition. */
export function createJobDescriptionUpdateController(
  initial: JobDescriptionUpdateState = { status: "idle" }
): JobDescriptionUpdateController {
  rejectActiveInitialState(initial);
  const state = createPublishedStateController(frozenState(initial));

  const revise = <Result>(
    operation: (current: JobDescriptionUpdateState) => Readonly<{
      state: JobDescriptionUpdateState;
      result?: Result;
    }>
  ): Result | undefined => {
    let result: Result | undefined;
    state.revise((current) => {
      const next = operation(current);
      result = next.result;
      return next.state === current ? current : frozenState(next.state);
    });
    return result;
  };

  const recordRetryMismatch = (candidate: JobDescriptionUpdateUnconfirmed, message: string) =>
    revise<JobDescriptionUpdateUnconfirmed>((current) => {
      if (current !== candidate || current.message === message) return { state: current };
      const next = Object.freeze({ ...candidate, message });
      return { state: next, result: next };
    });

  const recordInvalidInput = (
    candidate: JobDescriptionUpdateResolvedCandidate,
    evidence: Readonly<{ jobRef: JobRef; attemptedDescription: string; message: string }>
  ) => revise<Extract<JobDescriptionUpdateState, { status: "invalid" }>>((current) => {
    if (current !== candidate) return { state: current };
    const next = Object.freeze({ status: "invalid" as const, ...evidence });
    return { state: next, result: next };
  });

  const clearResolved = (candidate: JobDescriptionUpdateFeedbackCandidate) =>
    revise<Readonly<{ status: "idle" }>>((current) => {
      if (current !== candidate) return { state: current };
      const next = Object.freeze({ status: "idle" as const });
      return { state: next, result: next };
    });

  const beginPreparation = (
    candidate: JobDescriptionUpdateStartCandidate,
    attempt: JobDescriptionUpdateAttempt
  ) => revise<JobDescriptionUpdatePreparing>((current) => {
    if (current !== candidate ||
        (candidate.status === "unconfirmed" && !sameJobDescriptionUpdateAttempt(candidate, attempt))) {
      return { state: current };
    }
    const next = prepareJobDescriptionUpdate(
      attempt,
      candidate.status === "unconfirmed" ? candidate : null
    );
    return { state: next, result: next };
  });

  const recordPreparationFailure = (candidate: JobDescriptionUpdatePreparing, message: string) =>
    revise<JobDescriptionUpdateBeforeHandoffOutcome>((current) => {
      if (current !== candidate) return { state: current };
      const next = failJobDescriptionUpdateBeforeHandoff(candidate, message);
      return { state: next, result: next };
    });

  const cancelPreparation = (candidate: JobDescriptionUpdatePreparing) =>
    revise<Extract<JobDescriptionUpdateState, { status: "idle" | "unconfirmed" }>>((current) => {
      if (current !== candidate) return { state: current };
      const next = cancelJobDescriptionUpdatePreparation(candidate);
      return next.status === "idle" || next.status === "unconfirmed"
        ? { state: next, result: next }
        : { state: current };
    });

  const recordHandoff = (candidate: JobDescriptionUpdatePreparing) =>
    revise<JobDescriptionUpdateRunning>((current) => {
      if (current !== candidate) return { state: current };
      const next = handOffJobDescriptionUpdate(candidate);
      return { state: next, result: next };
    });

  const recordResult = (candidate: JobDescriptionUpdateRunning, evidence: JobDescriptionUpdateSettlementEvidence) =>
    revise<JobDescriptionUpdateSettled>((current) => {
      if (current !== candidate) return { state: current };
      const outcome = evidence.kind === "success"
        ? recordJobDescriptionUpdateSuccess(candidate, evidence.description)
        : evidence.kind === "rejected"
          ? recordJobDescriptionUpdateRejection(candidate, evidence.httpStatus, evidence.summary)
          : recordUnconfirmedJobDescriptionUpdate(candidate, evidence.message);
      const next = recordJobDescriptionUpdateSettled(current, candidate, outcome);
      return next === current
        ? { state: current }
        : { state: next, result: next as JobDescriptionUpdateSettled };
    });

  const stopTracking = (candidate: JobDescriptionUpdateUnconfirmed) =>
    revise<JobDescriptionUpdateNotTracked>((current) => {
      if (current !== candidate) return { state: current };
      const next = stopTrackingJobDescriptionUpdate(candidate);
      return { state: next, result: next };
    });

  const resumeTracking = (candidate: JobDescriptionUpdateNotTracked, target: JobDescriptionUpdateTarget | null) =>
    revise<JobDescriptionUpdateUnconfirmed>((current) => {
      if (current !== candidate) return { state: current };
      const next = resumeTrackingJobDescriptionUpdate(candidate, target);
      return next.status === "unconfirmed"
        ? { state: next, result: next }
        : { state: current };
    });

  const discardRecovery = (candidate: JobDescriptionUpdateNotTracked) =>
    revise<Readonly<{ status: "idle" }>>((current) => {
      if (current !== candidate) return { state: current };
      const next = Object.freeze({ status: "idle" as const });
      return { state: next, result: next };
    });

  const reconcileObservation = (
    candidate: JobDescriptionUpdateObservable,
    target: JobDescriptionUpdateTarget,
    description: JobDescription
  ) => revise<JobDescriptionUpdateObserved>((current) => {
    if (current !== candidate) return { state: current };
    const next = observeJobDescriptionUpdate(candidate, target, description);
    return next.status === "observed"
      ? { state: next, result: next }
      : { state: current };
  });

  const clearResolvedFeedback = () => {
    let result = state.read();
    state.revise((current) => {
      if (current.status !== "saved" && current.status !== "observed" && current.status !== "invalid") {
        result = current;
        return current;
      }
      result = frozenState({ status: "idle" });
      return result;
    });
    return result;
  };

  const resetForContext = (reason: JobDescriptionContextChangeReason) => {
    let result = state.read();
    if (result.status === "idle") {
      return result;
    }
    state.revise((current) => {
      const next = resetJobDescriptionUpdateForContextChange(current, reason);
      result = next === current ? current : frozenState(next);
      return result;
    });
    return result;
  };

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    recordRetryMismatch,
    recordInvalidInput,
    clearResolved,
    beginPreparation,
    recordPreparationFailure,
    cancelPreparation,
    recordHandoff,
    recordResult,
    stopTracking,
    resumeTracking,
    discardRecovery,
    reconcileObservation,
    clearResolvedFeedback,
    resetForContext
  });
}
