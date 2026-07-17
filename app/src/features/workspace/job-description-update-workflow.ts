import type { JobDescription } from "../../api/job-description";
import type { JobRef } from "../../api/job-ref";
import type { ProjectRef } from "../../api/project-ref";

export type JobDescriptionUpdateAttempt = Readonly<{
  apiOrigin: string;
  actorRef: string;
  projectRef: ProjectRef;
  jobRef: JobRef;
  description: JobDescription;
}>;

export type JobDescriptionUpdateState =
  | { status: "idle" }
  | ({
      status: "preparing";
      retryAnchorMessage?: string;
    } & JobDescriptionUpdateAttempt)
  | ({ status: "running" } & JobDescriptionUpdateAttempt)
  | ({ status: "saved" } & JobDescriptionUpdateAttempt)
  | ({ status: "observed"; message: string } & JobDescriptionUpdateAttempt)
  | { status: "invalid"; jobRef: JobRef; message: string }
  | ({ status: "unconfirmed"; message: string } & JobDescriptionUpdateAttempt)
  | ({ status: "not-tracked"; message: string } & JobDescriptionUpdateAttempt);

export type JobDescriptionUpdateAuthority = Readonly<{
  apiOrigin: string;
  actorRef: string | null;
  projectRef: ProjectRef | null;
  jobRef: JobRef | null;
}>;

export function jobDescriptionUpdateNeedsResolution(
  state: JobDescriptionUpdateState
): boolean {
  return state.status === "running" || state.status === "unconfirmed";
}

export function jobDescriptionUpdateLocksContext(
  state: JobDescriptionUpdateState
): boolean {
  return state.status === "preparing" ||
    jobDescriptionUpdateNeedsResolution(state);
}

export function resetJobDescriptionUpdateForContextChange(
  state: JobDescriptionUpdateState,
  reason: "credential-change" | "origin-change"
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
      ? "The API origin changed after this description request was handed off. Its outcome remains unconfirmed."
      : "The signing credential changed after this description request was handed off. Its outcome remains unconfirmed."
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
  state: JobDescriptionUpdateState
): JobDescriptionUpdateState {
  return state.status === "not-tracked" ? { status: "idle" } : state;
}

export function stopTrackingJobDescriptionUpdate(
  state: JobDescriptionUpdateState
): JobDescriptionUpdateState {
  return state.status !== "unconfirmed"
    ? state
    : {
        ...state,
        status: "not-tracked",
        message:
          "This description update is no longer tracked. Its original outcome remains unknown."
      };
}

export function resumeTrackingJobDescriptionUpdate(
  state: JobDescriptionUpdateState,
  authority: JobDescriptionUpdateAuthority
): JobDescriptionUpdateState {
  return state.status === "not-tracked" &&
      jobDescriptionUpdateAuthorityMatches(state, authority)
    ? {
        ...state,
        status: "unconfirmed",
        message:
          "The earlier description update remains unconfirmed. Retry the exact value or refresh Jobs."
      }
    : state;
}

export function jobDescriptionUpdateAuthorityMatches(
  attempt: JobDescriptionUpdateAttempt,
  authority: JobDescriptionUpdateAuthority
): boolean {
  return attempt.apiOrigin === authority.apiOrigin &&
    attempt.actorRef === authority.actorRef &&
    attempt.projectRef === authority.projectRef &&
    attempt.jobRef === authority.jobRef;
}
