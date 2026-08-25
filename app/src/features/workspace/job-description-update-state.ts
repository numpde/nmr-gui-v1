import type { JobDescription } from "../../api/job-description";
import type { JobRef } from "../../api/job-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";

export type JobDescriptionUpdateFailureStage =
  | "input-validation"
  | "request-preparation"
  | "api-response";

export type JobDescriptionUpdateAttempt = Readonly<{
  apiOrigin: string;
  actorRef: PrincipalRef;
  projectRef: ProjectRef;
  jobRef: JobRef;
  description: JobDescription;
}>;

export type JobDescriptionUpdateTarget = Omit<JobDescriptionUpdateAttempt, "description">;

export type JobDescriptionUpdateState =
  | { status: "idle" }
  | ({ status: "preparing"; retryAnchorMessage?: string } & JobDescriptionUpdateAttempt)
  | ({ status: "running"; retryAnchorMessage?: string } & JobDescriptionUpdateAttempt)
  | { status: "saved"; jobRef: JobRef; description: JobDescription }
  | { status: "observed"; jobRef: JobRef; message: string }
  | {
      status: "invalid";
      failureStage: JobDescriptionUpdateFailureStage;
      jobRef: JobRef;
      attemptedDescription: string;
      message: string;
    }
  | ({ status: "unconfirmed"; message: string } & JobDescriptionUpdateAttempt)
  | ({ status: "not-tracked"; message: string } & JobDescriptionUpdateAttempt);

export type JobDescriptionUpdatePreparing = Extract<JobDescriptionUpdateState, { status: "preparing" }>;
export type JobDescriptionUpdateRunning = Extract<JobDescriptionUpdateState, { status: "running" }>;
export type JobDescriptionUpdateNotTracked = Extract<JobDescriptionUpdateState, { status: "not-tracked" }>;
export type JobDescriptionUpdateBeforeHandoffOutcome = Extract<JobDescriptionUpdateState, { status: "invalid" | "unconfirmed" }>;
export type JobDescriptionUpdateSettled = Extract<JobDescriptionUpdateState, { status: "saved" | "invalid" | "unconfirmed" }>;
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
