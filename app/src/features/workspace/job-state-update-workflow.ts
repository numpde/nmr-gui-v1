import {
  sameJobSnapshotIdentity,
  type JobSnapshot
} from "../../api/job-snapshot";
import {
  nextJobAdmissionState,
  type JobAdmissionState
} from "../../api/job-state";
import type { JobRequestScope } from "./job-request-scope";

type JobStateUpdateAttempt = Readonly<{
  scope: JobRequestScope;
  expectedJob: JobSnapshot;
  desiredState: JobAdmissionState;
}>;

export type JobStateUpdateState =
  | Readonly<{ status: "idle" }>
  | (JobStateUpdateAttempt & Readonly<{ status: "preparing" }>)
  | Readonly<{
      status: "preparation-failed";
      scope: JobRequestScope;
      message: string;
    }>
  | (JobStateUpdateAttempt & Readonly<{ status: "running" }>)
  | Readonly<{
      status: "rejected";
      scope: JobRequestScope;
      message: string;
    }>
  | Readonly<{
      status: "unconfirmed";
      scope: JobRequestScope;
      expectedJob: JobSnapshot;
      message: string;
    }>;

export type JobStateUpdatePreparing = Extract<
  JobStateUpdateState,
  { status: "preparing" }
>;
export type JobStateUpdateRunning = Extract<
  JobStateUpdateState,
  { status: "running" }
>;
type JobStateUpdateUnconfirmed = Extract<
  JobStateUpdateState,
  { status: "unconfirmed" }
>;
export type JobStateUpdateDismissible = Extract<
  JobStateUpdateState,
  { status: "preparation-failed" | "rejected" | "unconfirmed" }
>;
export function beginJobStateUpdate(
  current: JobStateUpdateState,
  scope: JobRequestScope,
  expectedJob: JobSnapshot
): JobStateUpdatePreparing | undefined {
  if (jobStateUpdateLocksContext(current)) return undefined;
  const desiredState = nextJobAdmissionState(expectedJob.state);
  if (desiredState === undefined) return undefined;
  return Object.freeze({
    status: "preparing",
    scope,
    expectedJob,
    desiredState
  });
}

export function handOffJobStateUpdate(
  current: JobStateUpdateState,
  preparing: JobStateUpdatePreparing
): JobStateUpdateRunning | undefined {
  return current === preparing
    ? Object.freeze({ ...preparing, status: "running" })
    : undefined;
}

export function failJobStateUpdatePreparation(
  current: JobStateUpdateState,
  preparing: JobStateUpdatePreparing,
  message: string
): JobStateUpdateState | undefined {
  return current === preparing
    ? Object.freeze({
        status: "preparation-failed",
        scope: preparing.scope,
        message
      })
    : undefined;
}

export function recordJobStateUpdateResult(
  current: JobStateUpdateState,
  running: JobStateUpdateRunning,
  result:
    | Readonly<{ status: "committed" }>
    | Readonly<{ status: "rejected"; message: string }>
    | Readonly<{ status: "unconfirmed"; message: string }>
): JobStateUpdateState | undefined {
  if (current !== running) return undefined;
  if (result.status === "committed") {
    return Object.freeze({ status: "idle" });
  }
  if (result.status === "rejected") {
    return Object.freeze({
      status: "rejected",
      scope: running.scope,
      message: result.message
    });
  }
  return unconfirmedJobStateUpdate(running, result.message);
}

export function stopWaitingForJobStateUpdate(
  current: JobStateUpdateState,
  running: JobStateUpdateRunning,
  message: string
): JobStateUpdateState | undefined {
  return current === running
    ? unconfirmedJobStateUpdate(running, message)
    : undefined;
}

export function observeJobStateUpdate(
  current: JobStateUpdateState,
  observationScope: JobRequestScope,
  snapshot: JobSnapshot
): JobStateUpdateState | undefined {
  if (
    current.status !== "unconfirmed" ||
    !jobStateUpdateMatchesResource(current, observationScope) ||
    !sameJobSnapshotIdentity(current.expectedJob, snapshot)
  ) {
    return undefined;
  }
  return Object.freeze({ status: "idle" });
}

export function jobStateUpdateLocksContext(state: JobStateUpdateState): boolean {
  return state.status === "preparing" ||
    state.status === "running" ||
    state.status === "unconfirmed";
}

export function jobStateUpdateHasTabLocalRecovery(
  state: JobStateUpdateState
): boolean {
  return state.status === "running" || state.status === "unconfirmed";
}

export function jobStateUpdateMatchesResource(
  state: Exclude<JobStateUpdateState, { status: "idle" }>,
  scope: Pick<JobRequestScope, "apiOrigin" | "projectRef" | "jobRef">
): boolean {
  return state.scope.apiOrigin === scope.apiOrigin &&
    state.scope.projectRef === scope.projectRef &&
    state.scope.jobRef === scope.jobRef;
}

export function resetJobStateUpdateForContext(
  state: JobStateUpdateState,
  reason: "credential-change" | "origin-change" | "project-change" | "job-change"
): JobStateUpdateState {
  if (state.status === "running") {
    return unconfirmedJobStateUpdate(
      state,
      `The API may have received the Job-state update before the ${changedContext(reason)} changed. Refresh that Job before deciding whether to send another update.`
    );
  }
  return state.status === "idle" || state.status === "unconfirmed"
    ? state
    : Object.freeze({ status: "idle" });
}

function unconfirmedJobStateUpdate(
  attempt: JobStateUpdateAttempt,
  message: string
): JobStateUpdateUnconfirmed {
  return Object.freeze({
    status: "unconfirmed",
    scope: attempt.scope,
    expectedJob: attempt.expectedJob,
    message
  });
}

function changedContext(
  reason:
    | "credential-change"
    | "origin-change"
    | "project-change"
    | "job-change"
): "signing credential" | "API origin" | "Project" | "selected Job" {
  if (reason === "credential-change") return "signing credential";
  if (reason === "origin-change") return "API origin";
  if (reason === "project-change") return "Project";
  return "selected Job";
}
