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
  | ({
      status: "running";
      retryAnchorMessage?: string;
    } & JobDescriptionUpdateAttempt)
  | { status: "saved"; jobRef: JobRef; description: JobDescription }
  | { status: "observed"; jobRef: JobRef; message: string }
  | { status: "invalid"; jobRef: JobRef; message: string }
  | ({ status: "unconfirmed"; message: string } & JobDescriptionUpdateAttempt)
  | ({ status: "not-tracked"; message: string } & JobDescriptionUpdateAttempt);

export type JobDescriptionUpdateAuthority = Readonly<{
  apiOrigin: string;
  actorRef: string | null;
  projectRef: ProjectRef | null;
  jobRef: JobRef | null;
}>;

type Preparing = Extract<JobDescriptionUpdateState, { status: "preparing" }>;
type Running = Extract<JobDescriptionUpdateState, { status: "running" }>;

export function prepareJobDescriptionUpdate(
  attempt: JobDescriptionUpdateAttempt,
  retryAnchor: Extract<
    JobDescriptionUpdateState,
    { status: "unconfirmed" }
  > | null
): Preparing {
  if (
    retryAnchor !== null &&
    (retryAnchor.apiOrigin !== attempt.apiOrigin ||
      retryAnchor.actorRef !== attempt.actorRef ||
      retryAnchor.projectRef !== attempt.projectRef ||
      retryAnchor.jobRef !== attempt.jobRef ||
      retryAnchor.description !== attempt.description)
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

export function handOffJobDescriptionUpdate(candidate: Preparing): Running {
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
  candidate: Preparing,
  message: string
): JobDescriptionUpdateState {
  return candidate.retryAnchorMessage === undefined
    ? { status: "invalid", jobRef: candidate.jobRef, message }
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
  running: Running,
  description: JobDescription
): JobDescriptionUpdateState {
  return { status: "saved", jobRef: running.jobRef, description };
}

export function recordJobDescriptionUpdateRejection(
  running: Running,
  httpStatus: number,
  summary: string
): JobDescriptionUpdateState {
  return running.retryAnchorMessage === undefined
    ? {
        status: "invalid",
        jobRef: running.jobRef,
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
  running: Running,
  message: string
): JobDescriptionUpdateState {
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
  state: JobDescriptionUpdateState,
  jobRef: JobRef,
  description: JobDescription
): JobDescriptionUpdateState {
  if (
    (state.status !== "unconfirmed" && state.status !== "saved") ||
    state.jobRef !== jobRef
  ) return state;
  if (state.status === "unconfirmed") {
    if (state.description !== description) return state;
    return {
      status: "observed",
      jobRef,
      message:
        "Refresh observed the requested description as the current value."
    };
  }
  if (state.description === description) return state;
  return {
    status: "observed",
    jobRef,
    message:
      "Refresh verified a different current description. You can edit that value now."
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
  return jobDescriptionUpdateNeedsResolution(state) || state.status === "not-tracked";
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
