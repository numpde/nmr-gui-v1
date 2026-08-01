import type {
  JobListItem,
  JobListResult,
  JobListSuccess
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
import type { JobListCursorToken } from "../../api/list-cursor-token";
import {
  admitJobSelection,
  jobListResponseForScope,
  jobListRequestScope,
  jobListUpdateFromResult,
  jobListPageTarget,
  markRetainedJobCancelled,
  mergeRetainedJobSnapshot,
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
  type SelectedJobState
} from "./selected-job-state";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";

const SELECTED_JOB_IDENTITY_CONFLICT_MESSAGE =
  "The selected Job was returned with conflicting identity details.";

export type SelectedJobDetailReadState =
  | { status: "idle" }
  | {
      status: "running";
      target: JobSelectionTarget;
      candidate: SelectedJob;
    }
  | { status: "error"; target: JobSelectionTarget; message: string };

export type SelectedJobDetailReadAttempt = Extract<
  SelectedJobDetailReadState,
  { status: "running" }
>;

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
  running: JobListState;
  scope: ProjectRequestScope;
  previousResponse: JobListSuccess | null;
  cursorHistory: readonly JobListCursorToken[];
  loadingCursor?: JobListCursorToken;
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
  reset: () => JobDirectoryState;
}>;

const initialState: JobDirectoryState = {
  list: { status: "idle" },
  selected: undefined,
  detailRead: { status: "idle" }
};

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

export function createJobDirectoryController(
  initial: JobDirectoryState = initialState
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
    const running = runningJobList(
      scope,
      previousResponse,
      cursorHistory,
      cursor
    );
    const selected = cursor === undefined
      ? retainSelectedJobObservation(current.selected, scope)
      : current.selected;
    const detailRead = selected === current.selected
      ? current.detailRead
      : current.detailRead;
    const attempt = Object.freeze({
      running,
      scope,
      previousResponse,
      cursorHistory,
      ...(cursor === undefined ? {} : { loadingCursor: cursor })
    });
    return {
      state: Object.freeze({ list: running, selected, detailRead }),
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
    let update = jobListUpdateFromResult(
      result,
      attempt.scope,
      attempt.previousResponse,
      attempt.cursorHistory,
      attempt.loadingCursor
    );
    let selected = current.selected;
    let detailRead = current.detailRead;
    const previousSelected = current.selected;
    const previousDetail = current.detailRead;
    if (result.status === "success") {
      const reconciliation = reconcileSelectedJob(
        current.selected,
        attempt.scope,
        result.response.jobs,
        attempt.loadingCursor === undefined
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
          attempt.scope,
          attempt.previousResponse,
          attempt.cursorHistory,
          attempt.loadingCursor
        );
      }
    }
    const next = Object.freeze({
      list: update.state,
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
          attempt.loadingCursor === undefined &&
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
    const nextSelected = current.selected === undefined || candidate === undefined
      ? candidate
      : sameJobSelectionTarget(current.selected.target, candidate.target)
        ? reselectJobSnapshot(current.selected, candidate)
        : candidate;
    const detailRead = nextSelected === current.selected
      ? current.detailRead
      : { status: "idle" as const };
    const next = Object.freeze({
      list: options.resetList ? { status: "idle" as const } : current.list,
      selected: nextSelected,
      detailRead
    });
    return {
      state: next,
      result: selectionChange(
        current.selected,
        nextSelected,
        current.detailRead,
        detailRead
      )
    };
  })!;

  const selectFromList = (
    scope: ProjectRequestScope,
    target: JobSelectionTarget
  ) => {
    const admitted = admitJobSelection(state.read().list, scope, target);
    if (admitted === undefined) return undefined;
    const response = jobListResponseForScope(
      state.read().list,
      scope
    );
    const snapshot = response?.jobs.find((job) =>
      job.jobRef === admitted.selection
    );
    return snapshot === undefined
      ? undefined
      : selectCandidate(selectJobSnapshot(
          scope,
          snapshot,
          retainedJobObservation(state.read().list, scope)
        ));
  };

  const selectSoleCompleteJob = () => {
    const current = state.read();
    if (current.selected !== undefined || current.list.status !== "success") {
      return undefined;
    }
    const sole = soleItemWhenComplete(
      current.list.response.jobs,
      current.list.response.nextCursor === null
    );
    return sole === undefined
      ? undefined
      : selectCandidate(selectJobSnapshot(
          {
            apiOrigin: current.list.apiOrigin,
            credentialRevision: current.list.credentialRevision,
            principalRef: current.list.principalRef,
            projectRef: current.list.projectRef
          },
          sole
        ));
  };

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

  const ownsDetailRead = (attempt: SelectedJobDetailReadAttempt) =>
    state.read().detailRead === attempt &&
    state.read().selected === attempt.candidate;

  const recordDetailSuccess = (
    attempt: SelectedJobDetailReadAttempt,
    response: JobReadSuccess
  ) => revise<JobDirectoryDetailSettlement>((current) => {
    if (
      current.detailRead !== attempt ||
      current.selected !== attempt.candidate
    ) return { state: current };
    const admitted = selectJobRead(attempt.candidate.target, response);
    const identityConflict = response.job.jobRef !==
        attempt.candidate.snapshot.jobRef &&
      response.job.operationRef === attempt.candidate.snapshot.operationRef;
    if (identityConflict) {
      const selected = reconcileSelectedJob(
        current.selected,
        attempt.candidate.target.scope,
        [response.job]
      ).state;
      const detailRead = { status: "idle" as const };
      const next = Object.freeze({ ...current, selected, detailRead });
      return {
        state: next,
        result: {
          rejection: {
            cause: "aggregation-conflict",
            responseStatus: 200,
            message: SELECTED_JOB_IDENTITY_CONFLICT_MESSAGE
          },
          selection: selectionChange(
            current.selected,
            selected,
            current.detailRead,
            detailRead
          )
        }
      };
    }
    if (admitted === undefined) {
      const next = Object.freeze({ ...current, detailRead: { status: "idle" as const } });
      return {
        state: next,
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
            next.detailRead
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
    if (current.detailRead !== attempt) return { state: current };
    const next = {
      status: "error" as const,
      target: attempt.target,
      message
    };
    return {
      state: Object.freeze({ ...current, detailRead: next }),
      result: next
    };
  });

  const mergeJobSnapshot = (snapshot: JobListItem) =>
    revise<JobDirectorySelectionChange>((current) => {
      const list = mergeRetainedJobSnapshot(current.list, snapshot) ?? {
        status: "idle" as const
      };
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
      return {
        state: Object.freeze({
          list,
          selected,
          detailRead: current.detailRead
        }),
        result: selectionChange(
          current.selected,
          selected,
          current.detailRead,
          current.detailRead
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
    selectCandidate,
    beginDetailRead,
    ownsDetailRead,
    recordDetailSuccess,
    recordDetailFailure,
    mergeJobSnapshot,
    markJobCancelled,
    reset
  });
}
