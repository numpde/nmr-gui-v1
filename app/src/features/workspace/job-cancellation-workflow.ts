import type {
  JobCancellationResult,
  JobCancellationSuccess
} from "../../api/job-cancellation";
import type { JobSnapshot } from "../../api/job-snapshot";
import type { JobRef } from "../../api/job-ref";
import type { JobRequestScope } from "./job-request-scope";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";

export type JobCancellationAttempt = Readonly<{
  actorRef: string;
  jobRef: JobRef;
  apiOrigin: string;
  credentialRevision: number;
  projectRef: ProjectRequestScope["projectRef"];
}>;

export type JobCancellationConfirmationIntent = Readonly<{
  scope: ProjectRequestScope;
  jobRef: JobRef;
}>;

export type JobCancellationRetryBlock =
  | "api-origin"
  | "actor"
  | "project"
  | "credential-import"
  | "credential-not-ready";

export type JobCancellationNotTracked = Readonly<{
  status: "not-tracked";
  message: string;
}> & JobCancellationAttempt;

type JobCancellationResume = "initial" | "unconfirmed";

export type JobCancellationObservation = Readonly<
  Pick<JobSnapshot, "jobRef" | "state"> & {
    apiOrigin: string;
    projectRef: ProjectRequestScope["projectRef"];
  }
>;

export type JobCancellationState =
  | { status: "idle" }
  | ({
      status: "confirming";
      intent: JobCancellationConfirmationIntent;
    })
  | ({ status: "preparing"; resume: JobCancellationResume } &
      JobCancellationAttempt)
  | ({ status: "running"; resume: JobCancellationResume } &
      JobCancellationAttempt)
  | ({
      status: "committed";
      httpStatus: 200 | 201;
      response: JobCancellationSuccess;
    } & JobCancellationAttempt)
  | ({
      status: "rejected";
      httpStatus: number;
      message: string;
    } & JobCancellationAttempt)
  | ({ status: "unconfirmed"; message: string } & JobCancellationAttempt)
  | JobCancellationNotTracked
  | ({ status: "invalid"; message: string } & JobCancellationAttempt);

export type JobCancellationPreparing = Extract<
  JobCancellationState,
  { status: "preparing" }
>;

export type JobCancellationRunning = Extract<
  JobCancellationState,
  { status: "running" }
>;

export type JobCancellationSettled = Extract<
  JobCancellationState,
  { status: "committed" | "rejected" | "unconfirmed" }
>;

function cancellationAttempt(
  state: JobCancellationAttempt
): JobCancellationAttempt {
  return {
    actorRef: state.actorRef,
    jobRef: state.jobRef,
    apiOrigin: state.apiOrigin,
    credentialRevision: state.credentialRevision,
    projectRef: state.projectRef
  };
}

export function beginJobCancellationConfirmation(
  state: JobCancellationState,
  intent: JobCancellationConfirmationIntent
): JobCancellationState {
  if (!jobCancellationCanBeginConfirmation(state)) {
    throw new Error(
      `Cannot begin Job-cancellation confirmation while ${state.status}.`
    );
  }
  return {
    intent,
    status: "confirming"
  };
}

export function jobCancellationCanBeginConfirmation(
  state: JobCancellationState
): boolean {
  return !(
    state.status === "confirming" ||
    state.status === "preparing" ||
    state.status === "running" ||
    state.status === "unconfirmed" ||
    state.status === "not-tracked"
  );
}

export function dismissJobCancellationConfirmation(
  state: JobCancellationState
): JobCancellationState {
  return state.status === "confirming" ? { status: "idle" } : state;
}

export function clearJobCancellationFeedbackOutsideScope(
  state: JobCancellationState,
  scope: JobRequestScope | undefined
): JobCancellationState {
  if (
    state.status !== "confirming" &&
    state.status !== "committed" &&
    state.status !== "rejected" &&
    state.status !== "invalid"
  ) return state;
  const attempt = jobCancellationAttempt(state);
  return attempt !== undefined &&
      scope !== undefined &&
      attempt.jobRef === scope.jobRef &&
      sameProjectRequestScope(jobCancellationProjectScope(attempt), scope)
    ? state
    : { status: "idle" };
}

export function prepareJobCancellation(
  state: JobCancellationState,
  retryScope?: ProjectRequestScope
): JobCancellationPreparing {
  if (state.status === "confirming") {
    return {
      actorRef: state.intent.scope.principalRef,
      apiOrigin: state.intent.scope.apiOrigin,
      credentialRevision: state.intent.scope.credentialRevision,
      jobRef: state.intent.jobRef,
      projectRef: state.intent.scope.projectRef,
      status: "preparing",
      resume: "initial"
    };
  }
  if (state.status === "unconfirmed") {
    if (
      retryScope === undefined ||
      retryScope.apiOrigin !== state.apiOrigin ||
      retryScope.principalRef !== state.actorRef ||
      retryScope.projectRef !== state.projectRef
    ) {
      throw new Error("Job-cancellation retry requires its current Project scope.");
    }
    return {
      ...cancellationAttempt(state),
      credentialRevision: retryScope.credentialRevision,
      status: "preparing",
      resume: "unconfirmed"
    };
  }
  throw new Error(`Cannot prepare Job cancellation while ${state.status}.`);
}

export function jobCancellationAttempt(
  state: JobCancellationState
): JobCancellationAttempt | undefined {
  if (state.status === "idle") return undefined;
  return state.status === "confirming"
    ? {
        actorRef: state.intent.scope.principalRef,
        apiOrigin: state.intent.scope.apiOrigin,
        credentialRevision: state.intent.scope.credentialRevision,
        jobRef: state.intent.jobRef,
        projectRef: state.intent.scope.projectRef
      }
    : cancellationAttempt(state);
}

export function sameJobCancellationAttempt(
  left: JobCancellationState,
  right: JobCancellationState
): boolean {
  const leftAttempt = jobCancellationAttempt(left);
  const rightAttempt = jobCancellationAttempt(right);
  return leftAttempt !== undefined && rightAttempt !== undefined &&
    leftAttempt.actorRef === rightAttempt.actorRef &&
    leftAttempt.apiOrigin === rightAttempt.apiOrigin &&
    leftAttempt.credentialRevision === rightAttempt.credentialRevision &&
    leftAttempt.projectRef === rightAttempt.projectRef &&
    leftAttempt.jobRef === rightAttempt.jobRef;
}

export function jobCancellationProjectScope(
  state: JobCancellationAttempt
): ProjectRequestScope {
  return {
    apiOrigin: state.apiOrigin,
    credentialRevision: state.credentialRevision,
    principalRef: state.actorRef,
    projectRef: state.projectRef
  };
}

export function jobCancellationIsRetry(
  state: JobCancellationPreparing | JobCancellationRunning
): boolean {
  return state.resume === "unconfirmed";
}

export function recordJobCancellationPreparationFailure(
  state: JobCancellationPreparing,
  initialMessage: string,
  retryMessage: string
): JobCancellationState {
  return state.resume === "unconfirmed"
    ? {
        ...cancellationAttempt(state),
        status: "unconfirmed",
        message: retryMessage
      }
    : {
        ...cancellationAttempt(state),
        status: "invalid",
        message: initialMessage
      };
}

export function cancelJobCancellationPreparation(
  state: JobCancellationPreparing
): JobCancellationState {
  return state.resume === "unconfirmed"
    ? {
        ...cancellationAttempt(state),
        status: "unconfirmed",
        message:
          "The earlier cancellation remains unconfirmed. Retry preparation was cancelled before a request was sent."
      }
    : { status: "idle" };
}

export function markJobCancellationRunning(
  state: JobCancellationPreparing
): JobCancellationRunning {
  return { ...state, status: "running" };
}

export function recordJobCancellationResult(
  state: JobCancellationRunning,
  result: JobCancellationResult
): JobCancellationSettled {
  if (result.status === "committed") {
    return {
      ...cancellationAttempt(state),
      ...result
    };
  }
  if (state.resume === "unconfirmed") {
    const retryContext =
      result.status === "rejected"
        ? `The retry was rejected with HTTP ${result.httpStatus}.`
        : "The retry also returned an unconfirmed outcome.";
    return {
      ...cancellationAttempt(state),
      status: "unconfirmed",
      message: `The earlier cancellation remains unconfirmed. ${retryContext}`
    };
  }
  if (result.status === "rejected") {
    const message =
      result.cause === "invalid-request"
        ? "The cancellation request was invalid. This request did not cancel the Job."
        : result.cause === "authentication-failure"
          ? "The signing credential was not accepted. This request did not cancel the Job."
          : result.cause === "request-headers-too-large"
            ? "The cancellation request headers were too large. This request did not cancel the Job."
            : "Cancellation was not permitted. This request did not cancel the Job. Refresh Jobs to check the current state.";
    return {
      ...cancellationAttempt(state),
      status: "rejected",
      httpStatus: result.httpStatus,
      message
    };
  }
  return {
    ...cancellationAttempt(state),
    status: "unconfirmed",
    message:
      "The response did not confirm cancellation. The Job may already be cancelled. Retry the same cancellation."
  };
}

export function recordJobCancellationPortFailure(
  state: JobCancellationRunning
): JobCancellationSettled {
  return {
    ...cancellationAttempt(state),
    status: "unconfirmed",
    message:
      state.resume === "unconfirmed"
        ? "The earlier cancellation remains unconfirmed. The API may have received its retry, but no outcome was received."
        : "The API may have received the cancellation, but no outcome was received. The Job may already be cancelled. Retry the same cancellation."
  };
}

export function stopWaitingForJobCancellation(
  state: JobCancellationRunning
): Extract<JobCancellationState, { status: "unconfirmed" }> {
  return {
    ...cancellationAttempt(state),
    status: "unconfirmed",
    message:
      state.resume === "unconfirmed"
        ? "Stopped waiting for the retry. The earlier cancellation remains unconfirmed."
        : "Stopped waiting. The Job may already be cancelled. Retry the same cancellation to resolve it."
  };
}

export function stopTrackingJobCancellation(
  state: JobCancellationState
): JobCancellationState {
  if (state.status !== "unconfirmed") {
    throw new Error(`Cannot stop tracking Job cancellation while ${state.status}.`);
  }
  return {
    ...cancellationAttempt(state),
    status: "not-tracked",
    message:
      "Automatic recovery is paused. The Job may already be cancelled. Refresh jobs before acting on its state."
  };
}

export function resumeTrackingJobCancellation(
  state: JobCancellationState,
  apiOrigin: string,
  actorRef: string | null
): JobCancellationState {
  if (
    state.status !== "not-tracked" ||
    state.apiOrigin !== apiOrigin ||
    state.actorRef !== actorRef
  ) {
    return state;
  }
  return {
    ...cancellationAttempt(state),
    status: "unconfirmed",
    message:
      "Cancellation remains unconfirmed. Retry the same cancellation to resolve it."
  };
}

export function acceptCancelledJobWithoutReceipt(
  state: JobCancellationState,
  observation: JobCancellationObservation
): JobCancellationState {
  if (!jobCancellationLifecycleIsCancelled(state, observation)) {
    throw new Error(
      "Cannot accept Job cancellation without an exact cancelled lifecycle observation."
    );
  }
  return { status: "idle" };
}

export function reconcileStoppedJobCancellation(
  state: JobCancellationState,
  observation: JobCancellationObservation
): JobCancellationState {
  return state.status === "not-tracked" &&
    observation.apiOrigin === state.apiOrigin &&
    observation.projectRef === state.projectRef &&
    observation.jobRef === state.jobRef &&
    observation.state === "cancelled"
    ? { status: "idle" }
    : state;
}

export function jobCancellationLifecycleIsCancelled(
  state: JobCancellationState,
  observation: JobCancellationObservation
): boolean {
  return (
    state.status === "unconfirmed" &&
    observation.apiOrigin === state.apiOrigin &&
    observation.projectRef === state.projectRef &&
    observation.jobRef === state.jobRef &&
    observation.state === "cancelled"
  );
}

export function resetJobCancellationForContextChange(
  state: JobCancellationState
): JobCancellationState {
  const retained = clearJobCancellationFeedbackOutsideScope(state, undefined);
  if (retained !== state) return retained;
  if (state.status === "preparing") {
    return state.resume === "unconfirmed"
      ? {
          ...cancellationAttempt(state),
          status: "unconfirmed",
          message:
            "The earlier cancellation remains unconfirmed. Restore the request context before retrying the same cancellation."
        }
      : { status: "idle" };
  }
  if (state.status !== "running") return state;
  return {
    ...cancellationAttempt(state),
    status: "unconfirmed",
    message:
      state.resume === "unconfirmed"
        ? "The earlier cancellation remains unconfirmed. Its retry was interrupted when the request context changed. The Job may already be cancelled. Restore the request context before retrying the same cancellation."
        : "The request context changed before a cancellation outcome was received. The Job may already be cancelled. Restore the request context before retrying the same cancellation."
  };
}

export function jobCancellationActorMatches(
  state: JobCancellationState,
  actorRef: string | null
): boolean {
  return jobCancellationAttempt(state)?.actorRef === actorRef;
}

export function jobCancellationRetryBlock(
  attempt: JobCancellationAttempt,
  context: Readonly<{
    apiOrigin: string;
    actorRef: string | null;
    projectRef: ProjectRequestScope["projectRef"] | null;
    credentialImportOpen: boolean;
    credentialReady: boolean;
  }>
): JobCancellationRetryBlock | null {
  if (attempt.apiOrigin !== context.apiOrigin) return "api-origin";
  if (attempt.actorRef !== context.actorRef) return "actor";
  if (attempt.projectRef !== context.projectRef) return "project";
  if (context.credentialImportOpen) return "credential-import";
  return context.credentialReady ? null : "credential-not-ready";
}

export function jobCancellationHasTabLocalRecovery(
  state: JobCancellationState
): boolean {
  return (
    state.status === "running" ||
    state.status === "unconfirmed" ||
    state.status === "not-tracked" ||
    (state.status === "preparing" && state.resume === "unconfirmed")
  );
}

export function jobCancellationLocksCredential(
  state: JobCancellationState
): boolean {
  return (
    state.status === "confirming" ||
    state.status === "preparing" ||
    state.status === "running"
  );
}

export function jobCancellationLocksProjectScope(
  state: JobCancellationState
): boolean {
  return jobCancellationLocksCredential(state);
}
