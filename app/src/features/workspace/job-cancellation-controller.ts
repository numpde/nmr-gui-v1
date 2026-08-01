import type {
  JobCancellationResult,
  JobCancellationSuccess
} from "../../api/job-cancellation";
import type { JobRef } from "../../api/job-ref";
import type { JobSnapshot } from "../../api/job-snapshot";
import type { PrincipalRef } from "../../api/principal-ref";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import { isCurrentJobList, type JobListState } from "./job-list-state";
import type { JobRequestScope } from "./job-request-scope";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import type { SelectedJobState } from "./selected-job-state";

export type JobCancellationAttempt = Readonly<{
  actorRef: PrincipalRef;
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
  actorRef: PrincipalRef | null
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
  actorRef: PrincipalRef | null
): boolean {
  return jobCancellationAttempt(state)?.actorRef === actorRef;
}

export function jobCancellationRetryBlock(
  attempt: JobCancellationAttempt,
  context: Readonly<{
    apiOrigin: string;
    actorRef: PrincipalRef | null;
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

export type JobCancellationTarget = Readonly<{
  kind: "job-cancellation";
  scope: ProjectRequestScope;
  jobRef: JobRef;
}>;

export type JobCancellationContext = Readonly<{
  apiOrigin: string;
  actorRef: PrincipalRef | null;
  scope: ProjectRequestScope | undefined;
  selectedJob: SelectedJobState;
  credentialReady: boolean;
  credentialImportOpen: boolean;
}>;

export type JobCancellationAuthority = Readonly<
  JobCancellationContext & {
    cancellation: JobCancellationState;
  }
>;

type UnconfirmedWorkflow = Extract<
  JobCancellationState,
  { status: "unconfirmed" }
>;
type InactiveWorkflow = Exclude<JobCancellationState, JobCancellationRunning>;

/** Bind live request context to one cancellation snapshot. */
export function jobCancellationAuthority(
  context: JobCancellationContext,
  cancellation: JobCancellationState
): JobCancellationAuthority {
  return Object.freeze({ ...context, cancellation });
}

export function currentJobCancellationRetryBlock(
  authority: JobCancellationAuthority
) {
  const cancellation = authority.cancellation;
  return cancellation.status === "unconfirmed"
    ? jobCancellationRetryBlock(cancellation, {
        apiOrigin: authority.apiOrigin,
        actorRef: authority.actorRef,
        projectRef: authority.scope?.projectRef ?? null,
        credentialImportOpen: authority.credentialImportOpen,
        credentialReady: authority.credentialReady
      })
    : null;
}

export function prepareCurrentJobCancellationRetry(
  authority: JobCancellationAuthority
): JobCancellationPreparing | undefined {
  const cancellation = authority.cancellation;
  return cancellation.status === "unconfirmed" &&
      currentJobCancellationRetryBlock(authority) === null &&
      authority.scope !== undefined
    ? prepareJobCancellation(cancellation, authority.scope)
    : undefined;
}

export function currentJobCancellationObservation(
  jobList: JobListState,
  currentScope: ProjectRequestScope | undefined,
  cancellation: JobCancellationState
): JobCancellationObservation | undefined {
  const attempt = jobCancellationAttempt(cancellation);
  if (!isCurrentJobList(jobList, currentScope) || attempt === undefined) {
    return undefined;
  }
  const observed = jobList.response.jobs.find(
    (job) => job.jobRef === attempt.jobRef
  );
  return observed === undefined
    ? undefined
    : Object.freeze({
        apiOrigin: jobList.apiOrigin,
        projectRef: jobList.projectRef,
        jobRef: observed.jobRef,
        state: observed.state
      });
}

function submittedJobTarget(
  authority: JobCancellationAuthority
): JobCancellationTarget | undefined {
  if (
    authority.scope === undefined ||
    !authority.credentialReady ||
    authority.credentialImportOpen ||
    authority.selectedJob === undefined ||
    authority.selectedJob.observation !== "current" ||
    !sameProjectRequestScope(
      authority.selectedJob.target.scope,
      authority.scope
    )
  ) {
    return undefined;
  }
  const job = authority.selectedJob.snapshot;
  return job?.state === "submitted"
    ? Object.freeze({
        kind: "job-cancellation",
        scope: authority.scope,
        jobRef: job.jobRef
      })
    : undefined;
}

export function jobCancellationTarget(
  authority: JobCancellationAuthority
): JobCancellationTarget | undefined {
  const target = submittedJobTarget(authority);
  return target !== undefined &&
    jobCancellationCanBeginConfirmation(authority.cancellation)
    ? target
    : undefined;
}

export function admitJobCancellationTarget(
  authority: JobCancellationAuthority,
  candidate: JobCancellationTarget
): JobCancellationTarget | undefined {
  const current = jobCancellationTarget(authority);
  return current !== undefined &&
    candidate.kind === current.kind &&
    candidate.jobRef === current.jobRef &&
    sameProjectRequestScope(candidate.scope, current.scope)
    ? current
    : undefined;
}

export function beginAdmittedJobCancellation(
  authority: JobCancellationAuthority,
  candidate: JobCancellationTarget
): JobCancellationState | undefined {
  const target = admitJobCancellationTarget(authority, candidate);
  return target === undefined
    ? undefined
    : beginJobCancellationConfirmation(authority.cancellation, {
        scope: target.scope,
        jobRef: target.jobRef
      });
}

export function prepareCurrentJobCancellation(
  authority: JobCancellationAuthority
): JobCancellationPreparing | undefined {
  const target = submittedJobTarget(authority);
  const confirmation = authority.cancellation;
  return target !== undefined &&
    confirmation.status === "confirming" &&
    confirmation.intent.jobRef === target.jobRef &&
    sameProjectRequestScope(confirmation.intent.scope, target.scope)
    ? prepareJobCancellation(confirmation)
    : undefined;
}

export function admitPreparedJobCancellation(
  authority: JobCancellationAuthority,
  candidate: JobCancellationPreparing
): JobCancellationPreparing | undefined {
  if (
    authority.cancellation !== candidate ||
    authority.scope === undefined ||
    !authority.credentialReady ||
    authority.credentialImportOpen ||
    !sameProjectRequestScope(
      authority.scope,
      jobCancellationProjectScope(candidate)
    )
  ) return undefined;
  return candidate;
}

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
    authority: (context: JobCancellationContext) => JobCancellationAuthority;
    target: (context: JobCancellationContext) =>
      JobCancellationTarget | undefined;
    canPrepare: (context: JobCancellationContext) => boolean;
    retryBlock: (context: JobCancellationContext) =>
      ReturnType<typeof currentJobCancellationRetryBlock>;
    begin: (
      context: JobCancellationContext,
      candidate: JobCancellationTarget
    ) => JobCancellationState | undefined;
    prepare: (context: JobCancellationContext) =>
      JobCancellationPreparing | undefined;
    prepareRetry: (context: JobCancellationContext) =>
      JobCancellationPreparing | undefined;
    admitPrepared: (
      context: JobCancellationContext,
      candidate: JobCancellationPreparing
    ) => JobCancellationPreparing | undefined;
    currentObservation: (
      context: JobCancellationContext,
      jobList: JobListState
    ) => JobCancellationObservation | undefined;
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
 * Pure workflow policy, live admission, and request-handoff runtime transitions
 * share this implementation owner. Compatibility modules retain the historical
 * import paths without duplicating authority.
 */
export function createJobCancellationController(
  initial: JobCancellationState = { status: "idle" }
): JobCancellationController {
  const state = createPublishedStateController(initial);
  const authority = (context: JobCancellationContext) =>
    jobCancellationAuthority(context, state.read());
  const target = (context: JobCancellationContext) =>
    jobCancellationTarget(authority(context));
  const canPrepare = (context: JobCancellationContext) =>
    prepareCurrentJobCancellation(authority(context)) !== undefined;
  const retryBlock = (context: JobCancellationContext) =>
    currentJobCancellationRetryBlock(authority(context));
  const begin = (
    context: JobCancellationContext,
    candidate: JobCancellationTarget
  ) => {
    let admitted: JobCancellationState | undefined;
    state.revise((current) => {
      admitted = beginAdmittedJobCancellation(
        jobCancellationAuthority(context, current),
        candidate
      );
      return admitted === undefined
        ? current
        : transitionJobCancellationRuntime(current, admitted);
    });
    return admitted;
  };
  const prepare = (context: JobCancellationContext) => {
    let admitted: JobCancellationPreparing | undefined;
    state.revise((current) => {
      admitted = prepareCurrentJobCancellation(
        jobCancellationAuthority(context, current)
      );
      return admitted === undefined
        ? current
        : transitionJobCancellationRuntime(current, admitted);
    });
    return admitted;
  };
  const prepareRetry = (context: JobCancellationContext) => {
    let admitted: JobCancellationPreparing | undefined;
    state.revise((current) => {
      admitted = prepareCurrentJobCancellationRetry(
        jobCancellationAuthority(context, current)
      );
      return admitted === undefined
        ? current
        : transitionJobCancellationRuntime(current, admitted);
    });
    return admitted;
  };
  const admitPrepared = (
    context: JobCancellationContext,
    candidate: JobCancellationPreparing
  ) => admitPreparedJobCancellation(authority(context), candidate);
  const currentObservation = (
    context: JobCancellationContext,
    jobList: JobListState
  ) => currentJobCancellationObservation(
    jobList,
    context.scope,
    state.read()
  );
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
    authority,
    target,
    canPrepare,
    retryBlock,
    begin,
    prepare,
    prepareRetry,
    admitPrepared,
    currentObservation,
    transition,
    recordHandoff,
    recordSettled,
    stopWaiting,
    resetForContext
  });
}
