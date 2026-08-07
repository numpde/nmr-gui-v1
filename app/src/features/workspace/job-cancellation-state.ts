import type { JobRef } from "../../api/job-ref";
import {
  sameJobSnapshotIdentity,
  type JobSnapshot
} from "../../api/job-snapshot";
import { jobStateIsCancelled } from "../../api/job-state";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRequestScope } from "./project-request-scope";

export type JobCancellationAttempt = Readonly<{
  actorRef: PrincipalRef;
  expectedJob: JobSnapshot;
  jobRef: JobRef;
  apiOrigin: string;
  credentialRevision: number;
  projectRef: ProjectRequestScope["projectRef"];
}>;

export type JobCancellationConfirmationIntent = Readonly<{
  scope: ProjectRequestScope;
  expectedJob: JobSnapshot;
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

export type JobCancellationObservation = Readonly<
  Pick<JobSnapshot, "jobRef" | "state"> & {
    apiOrigin: string;
    projectRef: ProjectRequestScope["projectRef"];
  }
>;

type JobCancellationResume = "initial" | "unconfirmed";

export type JobCancellationState =
  | { status: "idle" }
  | { status: "confirming"; intent: JobCancellationConfirmationIntent }
  | ({ status: "preparing"; resume: JobCancellationResume } & JobCancellationAttempt)
  | ({ status: "running"; resume: JobCancellationResume } & JobCancellationAttempt)
  | ({ status: "committed"; httpStatus: 200; response: import("../../api/job-cancellation").JobCancellationSuccess } & JobCancellationAttempt)
  | ({ status: "rejected"; httpStatus: number; message: string } & JobCancellationAttempt)
  | ({ status: "unconfirmed"; message: string } & JobCancellationAttempt)
  | JobCancellationNotTracked
  | ({ status: "invalid"; message: string } & JobCancellationAttempt);

export type JobCancellationPreparing = Extract<JobCancellationState, { status: "preparing" }>;
export type JobCancellationRunning = Extract<JobCancellationState, { status: "running" }>;
export type JobCancellationSettled = Extract<JobCancellationState, { status: "committed" | "rejected" | "unconfirmed" }>;

export function cancellationAttempt(state: JobCancellationAttempt): JobCancellationAttempt {
  return {
    actorRef: state.actorRef,
    expectedJob: state.expectedJob,
    jobRef: state.jobRef,
    apiOrigin: state.apiOrigin,
    credentialRevision: state.credentialRevision,
    projectRef: state.projectRef
  };
}

export function jobCancellationAttempt(state: JobCancellationState): JobCancellationAttempt | undefined {
  if (state.status === "idle") return undefined;
  return state.status === "confirming"
    ? {
        actorRef: state.intent.scope.principalRef,
        apiOrigin: state.intent.scope.apiOrigin,
        credentialRevision: state.intent.scope.credentialRevision,
        expectedJob: state.intent.expectedJob,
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
    leftAttempt.jobRef === rightAttempt.jobRef &&
    sameJobSnapshotIdentity(leftAttempt.expectedJob, rightAttempt.expectedJob);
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

export function jobCancellationIsRetry(
  state: JobCancellationPreparing | JobCancellationRunning
): boolean {
  return state.resume === "unconfirmed";
}

export function jobCancellationLifecycleIsCancelled(
  state: JobCancellationState,
  observation: JobCancellationObservation
): boolean {
  return state.status === "unconfirmed" &&
    observation.apiOrigin === state.apiOrigin &&
    observation.projectRef === state.projectRef &&
    observation.jobRef === state.jobRef &&
    jobStateIsCancelled(observation.state);
}

export function jobCancellationActorMatches(
  state: JobCancellationState,
  actorRef: PrincipalRef | null
): boolean {
  return jobCancellationAttempt(state)?.actorRef === actorRef;
}
