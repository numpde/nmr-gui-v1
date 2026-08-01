import type { JobRef } from "../../api/job-ref";
import {
  beginJobCancellationConfirmation,
  jobCancellationAttempt,
  jobCancellationCanBeginConfirmation,
  jobCancellationProjectScope,
  jobCancellationRetryBlock,
  prepareJobCancellation,
  resetJobCancellationForContextChange,
  sameJobCancellationAttempt,
  type JobCancellationObservation,
  type JobCancellationPreparing,
  type JobCancellationRunning,
  type JobCancellationSettled,
  type JobCancellationState
} from "./job-cancellation-workflow";
import type { SelectedJobState } from "./selected-job-state";
import { isCurrentJobList, type JobListState } from "./job-list-state";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";

export type JobCancellationTarget = Readonly<{
  kind: "job-cancellation";
  scope: ProjectRequestScope;
  jobRef: JobRef;
}>;

export type JobCancellationContext = Readonly<{
  apiOrigin: string;
  actorRef: string | null;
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
 * Workflow policy remains pure. This controller binds live authority to its own
 * current snapshot and owns publication plus identity-guarded request-handoff
 * transitions, so callers cannot accidentally admit against another workflow.
 */
export function createJobCancellationController(
  initial: JobCancellationState = { status: "idle" }
): JobCancellationController {
  const state = createPublishedStateController(initial);
  const authority = (context: JobCancellationContext) =>
    jobCancellationAuthority(context, state.read());
  const target = (context: JobCancellationContext) =>
    jobCancellationTarget(authority(context));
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
