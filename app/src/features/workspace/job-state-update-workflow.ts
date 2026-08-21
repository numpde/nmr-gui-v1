import {
  sameJobSnapshotIdentity,
  type JobSnapshot
} from "../../api/job-snapshot";
import type { JobAdmissionState } from "../../api/job-state";
import type { JobRequestScope } from "./job-request-scope";

export type JobStateUpdateAttempt = Readonly<{
  scope: JobRequestScope;
  expectedJob: JobSnapshot;
  desiredState: JobAdmissionState;
}>;

export type JobStateUpdateState =
  | Readonly<{ status: "idle" }>
  | (JobStateUpdateAttempt & Readonly<{ status: "preparing" }>)
  | (JobStateUpdateAttempt & Readonly<{ status: "preparation-failed"; message: string }>)
  | (JobStateUpdateAttempt & Readonly<{ status: "running" }>)
  | (JobStateUpdateAttempt & Readonly<{ status: "committed" }>)
  | (JobStateUpdateAttempt & Readonly<{
      status: "rejected";
      httpStatus: number;
      message: string;
    }>)
  | (JobStateUpdateAttempt & Readonly<{
      status: "unconfirmed";
      message: string;
    }>);

export type JobStateUpdatePreparing = Extract<
  JobStateUpdateState,
  { status: "preparing" }
>;
export type JobStateUpdateRunning = Extract<
  JobStateUpdateState,
  { status: "running" }
>;
export type JobStateUpdateUnconfirmed = Extract<
  JobStateUpdateState,
  { status: "unconfirmed" }
>;
export function beginJobStateUpdate(
  current: JobStateUpdateState,
  scope: JobRequestScope,
  expectedJob: JobSnapshot,
  desiredState: JobAdmissionState
): JobStateUpdatePreparing | undefined {
  if (jobStateUpdateLocksContext(current)) return undefined;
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
    ? Object.freeze({ ...preparing, status: "preparation-failed", message })
    : undefined;
}

export function recordJobStateUpdateResult(
  current: JobStateUpdateState,
  running: JobStateUpdateRunning,
  result:
    | Readonly<{ status: "committed" }>
    | Readonly<{ status: "rejected"; httpStatus: number; message: string }>
    | Readonly<{ status: "unconfirmed"; message: string }>
): JobStateUpdateState | undefined {
  if (current !== running) return undefined;
  return Object.freeze({ ...running, ...result });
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
    return Object.freeze({
      ...state,
      status: "unconfirmed",
      message: `The API may have received the Job-state update before the ${changedContext(reason)} changed. Refresh that Job before deciding whether to send another update.`
    });
  }
  return state.status === "idle" || state.status === "unconfirmed"
    ? state
    : Object.freeze({ status: "idle" });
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
