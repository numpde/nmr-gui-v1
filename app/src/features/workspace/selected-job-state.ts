import type { JobListItem } from "../../api/job-list";
import type { JobReadSuccess } from "../../api/job-read";
import type { JobRef } from "../../api/job-ref";
import type { JobSpecification } from "../../api/job-specification";
import {
  cancelledJobSnapshot,
  reconcileJobSnapshot
} from "../../api/job-snapshot";
import {
  jobRequestScope,
  jobSelectionTarget,
  sameJobRequestScope,
  sameJobSelectionTarget,
  type JobRequestScope,
  type JobSelectionTarget
} from "./job-request-scope";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";

export type SelectedJob = Readonly<{
  target: JobSelectionTarget;
  snapshot: JobListItem;
  specification?: JobSpecification;
  observation: "current" | "retained" | "conflicted";
}>;

export type SelectedJobResourceKey = string & Readonly<{
  __selectedJobResourceKey: never;
}>;

export type SelectedJobState = SelectedJob | undefined;

/** Identifies the complete authority context behind one selected Job. */
export function selectedJobResourceKey(
  selectedJob: SelectedJob
): SelectedJobResourceKey {
  const { scope, selection } = selectedJob.target;
  return JSON.stringify([
    scope.apiOrigin,
    scope.credentialRevision,
    scope.principalRef,
    scope.projectRef,
    selection
  ]) as SelectedJobResourceKey;
}

export type SelectedJobDetailReadState =
  | { status: "idle" }
  | { status: "running"; target: JobSelectionTarget; candidate: SelectedJob }
  | { status: "error"; target: JobSelectionTarget; message: string };

export type SelectedJobDetailReadAttempt = Extract<
  SelectedJobDetailReadState,
  { status: "running" }
>;

export function selectedJobDetailReadIsRunningFor(
  state: SelectedJobDetailReadState,
  scope: JobRequestScope | undefined
): boolean {
  return state.status === "running" && scope !== undefined &&
    sameJobRequestScope(
      jobRequestScope(state.target.scope, state.target.selection), scope
    );
}

/** One selected-Job authority is shared by every Job-scoped read panel. */
export type SelectedJobResourceSelection =
  | {
      currentJobScope: JobRequestScope;
      description?: JobListItem["description"];
      identityConflictJobRef?: never;
    }
  | {
      currentJobScope?: undefined;
      description?: never;
      identityConflictJobRef?: undefined;
    }
  | {
      currentJobScope?: undefined;
      description?: never;
      identityConflictJobRef: JobRef;
    };

export type SelectedJobResourceContext =
  | Readonly<{ kind: "identity-conflict"; jobRef: JobRef }>
  | Readonly<{ kind: "no-job" }>
  | Readonly<{
      kind: "job";
      jobRef: JobRef;
      description?: JobListItem["description"];
    }>;

export function selectedJobResourceSelection(
  selectedJob: SelectedJobState,
  currentJobScope: JobRequestScope | undefined
): SelectedJobResourceSelection {
  if (selectedJob?.observation === "conflicted") {
    return { identityConflictJobRef: selectedJob.target.selection };
  }
  if (currentJobScope === undefined) return {};
  if (selectedJob === undefined) return { currentJobScope };
  const selectedJobScope = jobRequestScope(
    selectedJob.target.scope,
    selectedJob.target.selection
  );
  return sameJobRequestScope(selectedJobScope, currentJobScope)
    ? { currentJobScope, description: selectedJob.snapshot.description }
    : { currentJobScope };
}

export function selectedJobResourceContext(
  selection: SelectedJobResourceSelection
): SelectedJobResourceContext {
  if (selection.identityConflictJobRef !== undefined) {
    return Object.freeze({
      kind: "identity-conflict",
      jobRef: selection.identityConflictJobRef
    });
  }
  if (selection.currentJobScope === undefined) {
    return Object.freeze({ kind: "no-job" });
  }
  return Object.freeze({
    kind: "job",
    jobRef: selection.currentJobScope.jobRef,
    ...(selection.description === undefined
      ? {}
      : { description: selection.description })
  });
}

export type SelectedJobReconciliation = Readonly<{
  state: SelectedJobState;
  conflict: boolean;
}>;

/** Retained identity may be read; conflicting identity has no request scope. */
export function selectedJobRequestTarget(
  state: SelectedJobState
): JobSelectionTarget | undefined {
  return state?.observation === "conflicted" ? undefined : state?.target;
}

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

/** Admit detail only for the exact target that originated the Job read. */
export function selectJobRead(
  target: JobSelectionTarget,
  response: JobReadSuccess
): SelectedJobState {
  const selected = selectJobSnapshot(target.scope, response.job);
  return selected === undefined ||
      !sameJobSelectionTarget(selected.target, target)
    ? undefined
    : Object.freeze({
        ...selected,
        target,
        specification: response.specification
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

/** Re-admit a selection without letting retained collection data replace identity. */
export function reselectJobSnapshot(
  current: SelectedJobState,
  candidate: SelectedJobState
): SelectedJobState {
  if (
    current === undefined ||
    candidate === undefined ||
    !sameJobSelectionTarget(current.target, candidate.target)
  ) {
    return candidate;
  }
  return candidate.observation === "retained"
    ? retainSelectedJobObservation(current, candidate.target.scope)
    : mergeSelectedJob(current, candidate);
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
  const reconciled = reconcileJobSnapshot(current.snapshot, snapshot);
  if (reconciled === undefined) return conflictSelectedJob(current);
  if (
    reconciled === current.snapshot &&
    current.observation === "current"
  ) return current;
  return Object.freeze({
    ...current,
    snapshot: reconciled,
    observation: "current"
  });
}

function mergeSelectedJob(
  current: SelectedJobState,
  candidate: Exclude<SelectedJobState, undefined>
): SelectedJobState {
  const reconciled = replaceSelectedJobSnapshot(current, candidate.snapshot);
  if (
    reconciled === undefined ||
    reconciled.observation === "conflicted" ||
    candidate.specification === undefined
  ) return reconciled;
  return Object.freeze({
    ...reconciled,
    specification: candidate.specification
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
