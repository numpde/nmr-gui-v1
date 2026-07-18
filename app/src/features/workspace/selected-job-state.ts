import type { JobListItem } from "../../api/job-list";
import {
  cancelledJobSnapshot,
  sameJobSnapshotIdentity
} from "../../api/job-snapshot";
import {
  jobSelectionTarget,
  type JobSelectionTarget
} from "./job-request-scope";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";

export type SelectedJobState = Readonly<{
  target: JobSelectionTarget;
  snapshot: JobListItem;
  observation: "current" | "retained" | "conflicted";
}> | undefined;

export type SelectedJobReconciliation = Readonly<{
  state: SelectedJobState;
  conflict: boolean;
}>;

export function selectJobSnapshot(
  scope: ProjectRequestScope,
  snapshot: JobListItem,
  observation: "current" | "retained" = "current"
): SelectedJobState {
  if (snapshot.projectRef !== scope.projectRef) return undefined;
  return Object.freeze({
    target: jobSelectionTarget(scope, snapshot.jobRef),
    snapshot,
    observation
  });
}

export function reconcileSelectedJob(
  current: SelectedJobState,
  scope: ProjectRequestScope,
  snapshots: readonly JobListItem[],
  invalidateWhenAbsent = true
): SelectedJobReconciliation {
  if (
    current === undefined ||
    !sameProjectRequestScope(current.target.scope, scope)
  ) return { state: current, conflict: false };
  const observed = snapshots.find(
    (snapshot) => snapshot.jobRef === current.target.selection
  );
  if (observed === undefined) {
    const operationOwnerConflict = snapshots.some(
      (snapshot) =>
        snapshot.operationRef === current.snapshot.operationRef &&
        snapshot.jobRef !== current.snapshot.jobRef
    );
    if (operationOwnerConflict) {
      return {
        state: conflictSelectedJob(current),
        conflict: true
      };
    }
    return {
      state: invalidateWhenAbsent
        ? retainSelectedJobObservation(current, scope)
        : current,
      conflict: false
    };
  }
  const state = replaceSelectedJobSnapshot(current, observed);
  return {
    state,
    conflict: state?.observation === "conflicted"
  };
}

export function retainSelectedJobObservation(
  current: SelectedJobState,
  scope: ProjectRequestScope
): SelectedJobState {
  return current !== undefined &&
      sameProjectRequestScope(current.target.scope, scope) &&
      current.observation === "current"
    ? Object.freeze({ ...current, observation: "retained" })
    : current;
}

export function replaceSelectedJobSnapshot(
  current: SelectedJobState,
  snapshot: JobListItem
): SelectedJobState {
  if (
    current === undefined ||
    current.target.selection !== snapshot.jobRef ||
    current.target.scope.projectRef !== snapshot.projectRef
  ) return current;
  if (!sameJobSnapshotIdentity(current.snapshot, snapshot)) {
    return conflictSelectedJob(current);
  }
  const reconciled = current.snapshot?.state === "cancelled"
    ? cancelledJobSnapshot(snapshot)
    : snapshot;
  return Object.freeze({
    ...current,
    snapshot: reconciled,
    observation: "current"
  });
}

function conflictSelectedJob(
  current: Exclude<SelectedJobState, undefined>
): Exclude<SelectedJobState, undefined> {
  return current.observation === "conflicted"
    ? current
    : Object.freeze({ ...current, observation: "conflicted" });
}

export function markSelectedJobCancelled(
  current: SelectedJobState,
  jobRef: JobListItem["jobRef"]
): SelectedJobState {
  return current?.snapshot?.jobRef === jobRef
    ? Object.freeze({
        ...current,
        snapshot: cancelledJobSnapshot(current.snapshot)
      })
    : current;
}
