import type { JobRef } from "../../api/job-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRequestScope } from "./project-request-scope";

export type JobDeletionAttempt = Readonly<{
  actorRef: PrincipalRef;
  apiOrigin: string;
  credentialRevision: number;
  projectRef: ProjectRequestScope["projectRef"];
  jobRef: JobRef;
}>;

export type JobDeletionState =
  | { status: "idle" }
  | ({ status: "preparing"; resume: "initial" | "unconfirmed" } & JobDeletionAttempt)
  | ({ status: "running"; resume: "initial" | "unconfirmed" } & JobDeletionAttempt)
  | ({ status: "committed" } & JobDeletionAttempt)
  | ({ status: "invalid"; message: string } & JobDeletionAttempt)
  | ({ status: "rejected"; message: string } & JobDeletionAttempt)
  | ({ status: "unconfirmed"; message: string } & JobDeletionAttempt);

export type JobDeletionPreparing = Extract<JobDeletionState, { status: "preparing" }>;
export type JobDeletionRunning = Extract<JobDeletionState, { status: "running" }>;
export type JobDeletionUnconfirmed = Extract<JobDeletionState, { status: "unconfirmed" }>;

export function deletionAttempt(state: JobDeletionAttempt): JobDeletionAttempt {
  return {
    actorRef: state.actorRef,
    apiOrigin: state.apiOrigin,
    credentialRevision: state.credentialRevision,
    projectRef: state.projectRef,
    jobRef: state.jobRef
  };
}

export function jobDeletionProjectScope(
  state: JobDeletionAttempt
): ProjectRequestScope {
  return {
    apiOrigin: state.apiOrigin,
    credentialRevision: state.credentialRevision,
    principalRef: state.actorRef,
    projectRef: state.projectRef
  };
}

export function jobDeletionHasTabLocalRecovery(
  state: JobDeletionState
): boolean {
  return state.status === "running" || state.status === "unconfirmed" ||
    (state.status === "preparing" && state.resume === "unconfirmed");
}

export function jobDeletionLocksContext(state: JobDeletionState): boolean {
  return state.status === "preparing" || state.status === "running" ||
    state.status === "unconfirmed";
}
