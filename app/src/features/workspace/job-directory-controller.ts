import type {
  JobListItem,
  JobListResult
} from "../../api/job-list";
import type { JobReadSuccess } from "../../api/job-read";
import type { JobRef } from "../../api/job-ref";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import type { DiscoveryFailure } from "./discovery-failure";
import {
  admitReadTarget
} from "./page-target";
import type { ReadRejection } from "./read-update";
import {
  admitJobSelection,
  jobListResponseForScope,
  jobListRequestScope,
  jobListUpdateFromResult,
  jobListPageTarget,
  markRetainedJobCancelled,
  mergeRetainedJobSnapshot,
  removeRetainedJob,
  retainedJobSelectionTarget,
  retainedJobObservation,
  runningJobList,
  type JobListReadTarget,
  type JobListState
} from "./job-list-state";
import {
  sameJobSelectionTarget,
  type JobSelectionTarget
} from "./job-request-scope";
import {
  markSelectedJobCancelled,
  reconcileSelectedJob,
  reselectJobSnapshot,
  replaceSelectedJobSnapshot,
  retainSelectedJobObservation,
  selectJobRead,
  selectJobSnapshot,
  type SelectedJob,
  type SelectedJobDetailReadAttempt,
  type SelectedJobDetailReadState,
  type SelectedJobState
} from "./selected-job-state";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import {
  carryRefreshRecency,
  currentRefreshTimestamp,
  settleRefreshRecency,
  type RefreshClock
} from "./refresh-recency";

const SELECTED_JOB_IDENTITY_CONFLICT_MESSAGE =
  "The selected Job was returned with conflicting identity details.";

export type JobDirectoryState = Readonly<{
  list: JobListState;
  selected: SelectedJobState;
  detailRead: SelectedJobDetailReadState;
}>;

export type JobDirectorySelectionChange = Readonly<{
  previous: SelectedJobState;
  current: SelectedJobState;
  changed: boolean;
  targetChanged: boolean;
  enteredConflict: boolean;
  detailReadInvalidated: boolean;
  detailCandidate: SelectedJob | null;
}>;

export type JobListReadAttempt = Readonly<{
  kind: JobListReadTarget["kind"];
  running: Extract<JobListState, { status: "running" }>;
}>;

export type JobDirectoryListSettlement = Readonly<{
  rejection: ReadRejection | null;
  observedJobs: readonly JobListItem[];
  fullRefreshComplete: boolean;
  selection: JobDirectorySelectionChange;
}>;

export type JobDirectoryDetailSettlement = Readonly<{
  rejection: ReadRejection | null;
  selection: JobDirectorySelectionChange;
}>;

type PublicStateController = Pick<
  PublishedStateController<JobDirectoryState>,
  "read" | "subscribe"
>;

export type JobDirectoryController = PublicStateController & Readonly<{
  beginListRead: (
    scope: ProjectRequestScope,
    target: JobListReadTarget
  ) => JobListReadAttempt | undefined;
  ownsListRead: (attempt: JobListReadAttempt) => boolean;
  completeListRead: (
    attempt: JobListReadAttempt,
    result: Extract<JobListResult, { status: "success" }> | DiscoveryFailure
  ) => JobDirectoryListSettlement | undefined;
  selectSoleCompleteJob: () => JobDirectorySelectionChange | undefined;
  selectFromList: (
    scope: ProjectRequestScope,
    target: JobSelectionTarget
  ) => JobDirectorySelectionChange | undefined;
  selectFromListRef: (
    currentScope: ProjectRequestScope,
    jobRef: JobRef
  ) => JobDirectorySelectionChange | undefined;
  selectCandidate: (
    candidate: SelectedJobState,
    options?: Readonly<{ resetList?: boolean }>
  ) => JobDirectorySelectionChange;
  beginDetailRead: (
    candidate: SelectedJob
  ) => SelectedJobDetailReadAttempt | undefined;
  ownsDetailRead: (attempt: SelectedJobDetailReadAttempt) => boolean;
  recordDetailSuccess: (
    attempt: SelectedJobDetailReadAttempt,
    response: JobReadSuccess
  ) => JobDirectoryDetailSettlement | undefined;
  recordDetailFailure: (
    attempt: SelectedJobDetailReadAttempt,
    message: string
  ) => SelectedJobDetailReadState | undefined;
  mergeJobSnapshot: (snapshot: JobListItem) => JobDirectorySelectionChange;
  markJobCancelled: (
    scope: ProjectRequestScope,
    jobRef: JobRef
  ) => JobDirectorySelectionChange;
  removeJob: (
    scope: ProjectRequestScope,
    jobRef: JobRef
  ) => JobDirectorySelectionChange;
  reset: () => JobDirectoryState;
}>;

const initialState: JobDirectoryState = {
  list: { status: "idle" },
  selected: undefined,
  detailRead: { status: "idle" }
};

function scopeFromRunningJobList(
  running: Extract<JobListState, { status: "running" }>
): ProjectRequestScope {
  const scope = jobListRequestScope(running);
  if (scope === undefined) {
    throw new Error("JobDirectoryController running Job list has no request scope.");
  }
  return scope;
}

function soleItemWhenComplete<T>(
  items: readonly T[],
  complete: boolean
): T | undefined {
  return complete && items.length === 1 ? items[0] : undefined;
}

function selectionChange(
  previous: SelectedJobState,
  current: SelectedJobState,
  previousDetail: SelectedJobDetailReadState,
  detailRead: SelectedJobDetailReadState
): JobDirectorySelectionChange {
  const targetChanged = previous === undefined
    ? current !== undefined
    : current === undefined ||
      !sameJobSelectionTarget(previous.target, current.target);
  return {
    previous,
    current,
    changed: previous !== current,
    targetChanged,
    enteredConflict: current?.observation === "conflicted" &&
      previous?.observation !== "conflicted",
    detailReadInvalidated: previousDetail !== detailRead &&
      detailRead.status === "idle",
    detailCandidate: current !== undefined &&
        current.specification === undefined &&
        current.observation !== "conflicted"
      ? current
      : null
  };
}

function selectedJobOwnsDetailAttempt(
  selected: SelectedJobState,
  attempt: SelectedJobDetailReadAttempt
): selected is SelectedJob {
  return selected !== undefined &&
    selected.specification === undefined &&
    selected.observation !== "conflicted" &&
    selected.snapshot === attempt.candidate.snapshot &&
    sameJobSelectionTarget(selected.target, attempt.candidate.target);
}

function selectJobDirectoryCandidate(
  current: JobDirectoryState,
  candidate: SelectedJobState,
  resetList = false
): Readonly<{
  state: JobDirectoryState;
  change: JobDirectorySelectionChange;
}> {
  const nextSelected = current.selected === undefined || candidate === undefined
    ? candidate
    : sameJobSelectionTarget(current.selected.target, candidate.target)
      ? reselectJobSnapshot(current.selected, candidate)
      : candidate;
  const detailRead = nextSelected === current.selected ||
      current.detailRead.status === "idle"
    ? current.detailRead
    : { status: "idle" as const };
  const list = resetList ? { status: "idle" as const } : current.list;
  const state = list === current.list &&
      nextSelected === current.selected &&
      detailRead === current.detailRead
    ? current
    : Object.freeze({ list, selected: nextSelected, detailRead });
  return {
    state,
    change: selectionChange(
      current.selected,
      nextSelected,
      current.detailRead,
      detailRead
    )
  };
}

export function createJobDirectoryController(
  initial: JobDirectoryState = initialState,
  now: RefreshClock = currentRefreshTimestamp
): JobDirectoryController {
  const state = createPublishedStateController(initial);

  const revise = <Result>(
    operation: (current: JobDirectoryState) => Readonly<{
      state: JobDirectoryState;
      result?: Result;
    }>
  ): Result | undefined => {
    let result: Result | undefined;
    state.revise((current) => {
      const next = operation(current);
      result = next.result;
      return next.state;
    });
    return result;
  };

  const beginListRead = (
    scope: ProjectRequestScope,
    target: JobListReadTarget
  ): JobListReadAttempt | undefined => revise<JobListReadAttempt>((current) => {
    const admitted = admitReadTarget(
      jobListPageTarget(current.list),
      scope,
      target,
      current.list.status === "running",
      sameProjectRequestScope
    );
    if (admitted === undefined) return { state: current };
    const cursor = admitted.kind === "continuation"
      ? admitted.cursor
      : undefined;
    const cursorHistory = admitted.kind === "continuation"
      ? admitted.consumedCursors
      : [];
    const previousResponse = jobListResponseForScope(current.list, scope);
    const previousScope = jobListRequestScope(current.list);
    const running = carryRefreshRecency(
      runningJobList(
        scope,
        previousResponse,
        cursorHistory,
        cursor
      ),
      current.list,
      previousScope !== undefined && sameProjectRequestScope(previousScope, scope)
    ) as Extract<JobListState, { status: "running" }>;
    const selected = cursor === undefined
      ? retainSelectedJobObservation(current.selected, scope)
      : current.selected;
    const attempt = Object.freeze({ kind: admitted.kind, running });
    return {
      state: Object.freeze({
        list: running,
        selected,
        detailRead: current.detailRead
      }),
      result: attempt
    };
  });

  const ownsListRead = (attempt: JobListReadAttempt) =>
    state.read().list === attempt.running;

  const completeListRead = (
    attempt: JobListReadAttempt,
    result: Extract<JobListResult, { status: "success" }> | DiscoveryFailure
  ) => revise<JobDirectoryListSettlement>((current) => {
    if (current.list !== attempt.running) return { state: current };
    const running = attempt.running;
    const scope = scopeFromRunningJobList(running);
    let update = jobListUpdateFromResult(
      result,
      scope,
      running.response,
      running.cursorHistory,
      running.loadingCursor
    );
    let selected = current.selected;
    let detailRead = current.detailRead;
    const previousSelected = current.selected;
    const previousDetail = current.detailRead;
    if (result.status === "success") {
      const reconciliation = reconcileSelectedJob(
        current.selected,
        scope,
        result.response.jobs,
        running.loadingCursor === undefined
      );
      selected = reconciliation.state;
      if (selected !== current.selected) detailRead = { status: "idle" };
      if (reconciliation.conflict) {
        update = jobListUpdateFromResult(
          {
            status: "aggregation-conflict",
            httpStatus: result.httpStatus,
            title: SELECTED_JOB_IDENTITY_CONFLICT_MESSAGE
          },
          scope,
          running.response,
          running.cursorHistory,
          running.loadingCursor
        );
      }
    }
    const list = settleRefreshRecency(
      update.state,
      running,
      update.state.status === "success" && attempt.kind === "refresh",
      now
    );
    const next = Object.freeze({
      list,
      selected,
      detailRead
    });
    const successful = next.list.status === "success";
    return {
      state: next,
      result: {
        rejection: update.rejection,
        observedJobs: successful && result.status === "success"
          ? result.response.jobs
          : [],
        fullRefreshComplete: successful &&
          running.loadingCursor === undefined &&
          result.status === "success" &&
          result.response.nextCursor === null,
        selection: selectionChange(
          previousSelected,
          selected,
          previousDetail,
          detailRead
        )
      }
    };
  });

  const selectCandidate = (
    candidate: SelectedJobState,
    options: Readonly<{ resetList?: boolean }> = {}
  ) => revise<JobDirectorySelectionChange>((current) => {
    const selected = selectJobDirectoryCandidate(
      current,
      candidate,
      options.resetList
    );
    return {
      state: selected.state,
      result: selected.change
    };
  })!;

  const selectFromList = (
    scope: ProjectRequestScope,
    target: JobSelectionTarget
  ) => revise<JobDirectorySelectionChange>((current) => {
    const admitted = admitJobSelection(current.list, scope, target);
    if (admitted === undefined) return { state: current };
    const response = jobListResponseForScope(current.list, scope);
    const snapshot = response?.jobs.find((job) =>
      job.jobRef === admitted.selection
    );
    if (snapshot === undefined) return { state: current };
    const selected = selectJobDirectoryCandidate(
      current,
      selectJobSnapshot(
        scope,
        snapshot,
        retainedJobObservation(current.list, scope)
      )
    );
    return { state: selected.state, result: selected.change };
  });

  const selectFromListRef = (
    currentScope: ProjectRequestScope,
    jobRef: JobRef
  ) => revise<JobDirectorySelectionChange>((current) => {
    const target = retainedJobSelectionTarget(current.list, jobRef);
    if (
      target === undefined ||
      !sameProjectRequestScope(target.scope, currentScope)
    ) return { state: current };
    const response = jobListResponseForScope(current.list, currentScope);
    const snapshot = response?.jobs.find((job) => job.jobRef === jobRef);
    if (snapshot === undefined) return { state: current };
    const selected = selectJobDirectoryCandidate(
      current,
      selectJobSnapshot(
        currentScope,
        snapshot,
        retainedJobObservation(current.list, currentScope)
      )
    );
    return { state: selected.state, result: selected.change };
  });

  const selectSoleCompleteJob = () =>
    revise<JobDirectorySelectionChange>((current) => {
    if (current.selected !== undefined || current.list.status !== "success") {
      return { state: current };
    }
    const sole = soleItemWhenComplete(
      current.list.response.jobs,
      current.list.response.nextCursor === null
    );
    if (sole === undefined) return { state: current };
    const selected = selectJobDirectoryCandidate(
      current,
      selectJobSnapshot({
        apiOrigin: current.list.apiOrigin,
        credentialRevision: current.list.credentialRevision,
        principalRef: current.list.principalRef,
        projectRef: current.list.projectRef
      }, sole)
    );
    return { state: selected.state, result: selected.change };
  });

  const beginDetailRead = (candidate: SelectedJob) =>
    revise<SelectedJobDetailReadAttempt>((current) => {
      if (
        current.selected !== candidate ||
        candidate.specification !== undefined ||
        candidate.observation === "conflicted" ||
        current.detailRead.status === "running"
      ) return { state: current };
      const attempt = Object.freeze({
        status: "running" as const,
        target: candidate.target,
        candidate
      });
      return {
        state: Object.freeze({
          ...current,
          detailRead: attempt
        }),
        result: attempt
      };
    });

  const ownsDetailRead = (attempt: SelectedJobDetailReadAttempt) => {
    const current = state.read();
    return current.detailRead === attempt &&
      selectedJobOwnsDetailAttempt(current.selected, attempt);
  };

  const recordDetailSuccess = (
    attempt: SelectedJobDetailReadAttempt,
    response: JobReadSuccess
  ) => revise<JobDirectoryDetailSettlement>((current) => {
    if (
      current.detailRead !== attempt ||
      !selectedJobOwnsDetailAttempt(current.selected, attempt)
    ) return { state: current };
    const admitted = selectJobRead(current.selected.target, response);
    if (admitted === undefined) {
      const detailRead = {
        status: "error" as const,
        target: current.selected.target,
        message: "The API returned details for a different Job."
      };
      return {
        state: Object.freeze({ ...current, detailRead }),
        result: {
          rejection: {
            cause: "malformed-response",
            responseStatus: 200,
            message: "The API returned details for a different Job."
          },
          selection: selectionChange(
            current.selected,
            current.selected,
            current.detailRead,
            detailRead
          )
        }
      };
    }
    const selected = reselectJobSnapshot(current.selected, admitted);
    const detailRead = { status: "idle" as const };
    const next = Object.freeze({ ...current, selected, detailRead });
    const conflict = selected?.observation === "conflicted";
    return {
      state: next,
      result: {
        rejection: conflict
          ? {
              cause: "aggregation-conflict",
              responseStatus: 200,
              message: SELECTED_JOB_IDENTITY_CONFLICT_MESSAGE
            }
          : null,
        selection: selectionChange(
          current.selected,
          selected,
          current.detailRead,
          detailRead
        )
      }
    };
  });

  const recordDetailFailure = (
    attempt: SelectedJobDetailReadAttempt,
    message: string
  ) => revise<SelectedJobDetailReadState>((current) => {
    if (
      current.detailRead !== attempt ||
      !selectedJobOwnsDetailAttempt(current.selected, attempt)
    ) return { state: current };
    const next = {
      status: "error" as const,
      target: current.selected.target,
      message
    };
    return {
      state: Object.freeze({ ...current, detailRead: next }),
      result: next
    };
  });

  const mergeJobSnapshot = (snapshot: JobListItem) =>
    revise<JobDirectorySelectionChange>((current) => {
      const interruptedList = snapshot.state === "cancelled" &&
          current.list.status === "running"
        ? markRetainedJobCancelled(current.list, snapshot.jobRef)
        : current.list;
      const list = mergeRetainedJobSnapshot(interruptedList, snapshot) ??
        (interruptedList === current.list
          ? { status: "idle" as const }
          : interruptedList);
      const selected = replaceSelectedJobSnapshot(current.selected, snapshot);
      const detailRead = selected === current.selected
        ? current.detailRead
        : { status: "idle" as const };
      return {
        state: Object.freeze({ list, selected, detailRead }),
        result: selectionChange(
          current.selected,
          selected,
          current.detailRead,
          detailRead
        )
      };
    })!;

  const markJobCancelled = (scope: ProjectRequestScope, jobRef: JobRef) =>
    revise<JobDirectorySelectionChange>((current) => {
      const listScope = jobListRequestScope(current.list);
      const list = listScope !== undefined &&
          sameProjectRequestScope(listScope, scope)
        ? markRetainedJobCancelled(current.list, jobRef)
        : current.list;
      const selected = current.selected !== undefined &&
          sameProjectRequestScope(current.selected.target.scope, scope)
        ? markSelectedJobCancelled(current.selected, jobRef)
        : current.selected;
      const detailRead = selected === current.selected
        ? current.detailRead
        : { status: "idle" as const };
      return {
        state: Object.freeze({
          list,
          selected,
          detailRead
        }),
        result: selectionChange(
          current.selected,
          selected,
          current.detailRead,
          detailRead
        )
      };
    })!;

  const removeJob = (scope: ProjectRequestScope, jobRef: JobRef) =>
    revise<JobDirectorySelectionChange>((current) => {
      const listScope = jobListRequestScope(current.list);
      const list = listScope !== undefined &&
          sameProjectRequestScope(listScope, scope)
        ? removeRetainedJob(current.list, jobRef)
        : current.list;
      const selected = current.selected !== undefined &&
          sameProjectRequestScope(current.selected.target.scope, scope) &&
          current.selected.target.selection === jobRef
        ? undefined
        : current.selected;
      const detailRead = selected === current.selected
        ? current.detailRead
        : { status: "idle" as const };
      return {
        state: Object.freeze({ list, selected, detailRead }),
        result: selectionChange(
          current.selected,
          selected,
          current.detailRead,
          detailRead
        )
      };
    })!;

  const reset = () => {
    const next = Object.freeze(initialState);
    state.revise(() => next);
    return next;
  };

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    beginListRead,
    ownsListRead,
    completeListRead,
    selectSoleCompleteJob,
    selectFromList,
    selectFromListRef,
    selectCandidate,
    beginDetailRead,
    ownsDetailRead,
    recordDetailSuccess,
    recordDetailFailure,
    mergeJobSnapshot,
    markJobCancelled,
    removeJob,
    reset
  });
}
