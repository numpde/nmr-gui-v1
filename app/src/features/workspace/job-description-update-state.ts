import type { JobDescription } from "../../api/job-description";
import type { JobRef } from "../../api/job-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";

export type JobDescriptionUpdateFailure =
  | Readonly<{ kind: "input-validation" }>
  | Readonly<{ kind: "request-preparation" }>
  | Readonly<{
      kind: "api-rejection";
      httpStatus: number;
      summary: string;
    }>;
export type JobDescriptionUpdateReportableFailure = Exclude<
  JobDescriptionUpdateFailure,
  Readonly<{ kind: "input-validation" }>
>;

type JobDescriptionUpdateInputFailure = Extract<
  JobDescriptionUpdateFailure,
  Readonly<{ kind: "input-validation" }>
>;
type JobDescriptionUpdatePreparationFailure = Extract<
  JobDescriptionUpdateFailure,
  Readonly<{ kind: "request-preparation" }>
>;
type JobDescriptionUpdateApiRejection = Extract<
  JobDescriptionUpdateFailure,
  Readonly<{ kind: "api-rejection" }>
>;

export type JobDescriptionUpdateAttempt = Readonly<{
  apiOrigin: string;
  actorRef: PrincipalRef;
  projectRef: ProjectRef;
  jobRef: JobRef;
  description: JobDescription;
}>;

export type JobDescriptionUpdateTarget = Omit<JobDescriptionUpdateAttempt, "description">;

export type JobDescriptionUpdateInvalid<
  Failure extends JobDescriptionUpdateFailure = JobDescriptionUpdateFailure
> = Readonly<{
  status: "invalid";
  failure: Failure;
  jobRef: JobRef;
  attemptedDescription: string;
  message: string;
}>;

export type JobDescriptionUpdateState =
  | { status: "idle" }
  | ({ status: "preparing"; retryAnchorMessage?: string } & JobDescriptionUpdateAttempt)
  | ({ status: "running"; retryAnchorMessage?: string } & JobDescriptionUpdateAttempt)
  | { status: "saved"; jobRef: JobRef; description: JobDescription }
  | { status: "observed"; jobRef: JobRef; message: string }
  | JobDescriptionUpdateInvalid
  | ({ status: "unconfirmed"; message: string } & JobDescriptionUpdateAttempt)
  | ({ status: "not-tracked"; message: string } & JobDescriptionUpdateAttempt);

export type JobDescriptionUpdatePreparing = Extract<JobDescriptionUpdateState, { status: "preparing" }>;
export type JobDescriptionUpdateRunning = Extract<JobDescriptionUpdateState, { status: "running" }>;
export type JobDescriptionUpdateNotTracked = Extract<JobDescriptionUpdateState, { status: "not-tracked" }>;
export type JobDescriptionUpdateBeforeHandoffOutcome =
  | JobDescriptionUpdateInvalid<JobDescriptionUpdatePreparationFailure>
  | Extract<JobDescriptionUpdateState, { status: "unconfirmed" }>;
export type JobDescriptionUpdateRejectionOutcome =
  | JobDescriptionUpdateInvalid<JobDescriptionUpdateApiRejection>
  | Extract<JobDescriptionUpdateState, { status: "unconfirmed" }>;
export type JobDescriptionUpdateSettled =
  | Extract<JobDescriptionUpdateState, { status: "saved" }>
  | JobDescriptionUpdateRejectionOutcome;
export type JobDescriptionUpdateInputInvalid =
  JobDescriptionUpdateInvalid<JobDescriptionUpdateInputFailure>;
export type JobDescriptionUpdateObservable = Extract<JobDescriptionUpdateState, { status: "saved" | "unconfirmed" }>;
export type JobDescriptionUpdateObserved = Extract<JobDescriptionUpdateState, { status: "observed" }>;
export type JobDescriptionRecovery = Extract<JobDescriptionUpdateState, { status: "unconfirmed" | "not-tracked" }>;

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
  return jobDescriptionUpdateMatchesTarget(left, right) &&
    left.description === right.description;
}
