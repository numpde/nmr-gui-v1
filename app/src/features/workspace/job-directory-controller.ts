import { reconcileResourceRecords, reconcileResourceValue, type ResourceRevalidation } from "./resource-revalidation";
import type { JobListCursorToken } from "../../api/list-cursor-token";
import type {
  JobListItem,
  JobListResult
} from "../../api/job-list";
import type { JobReadSuccess } from "../../api/job-read";
import type { JobRef } from "../../api/job-ref";
import { reconcileJobSnapshot } from "../../api/job-snapshot";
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
  jobListResponseForScope,
  jobListRequestScope,
  jobListUpdateFromResult,
  jobListPageTarget,
  markRetainedJobCancelled,
  interruptJobListRead,
  mergeRetainedJobSnapshot,
  removeRetainedJob,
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
  reconcileSelectedJob,
  reselectJobSnapshot,
  replaceSelectedJobSnapshot,
  selectJobRead,
  selectJobSnapshot,
  retainSelectedJobObservation,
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
const CREATED_JOB_IDENTITY_CONFLICT_MESSAGE =
  "A newly created Job conflicts with the Jobs returned by the API.";

export type JobDirectoryState = Readonly<{
  list: JobListState;
  createdJobs: readonly CreatedJobObservation[];
  selected: SelectedJobState;
  detailRead: SelectedJobDetailReadState;
}>;

export type CreatedJobObservation =
  | Readonly<{
      kind: "pin";
      scope: ProjectRequestScope;
      jobRef: JobRef;
    }>
  | Readonly<{
      kind: "unlisted";
      scope: ProjectRequestScope;
      jobRef: JobRef;
      snapshot: JobListItem;
      observation: "current" | "retained";
      supersededList?: JobListState;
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
    result: Extract<JobListResult, { status: "success" }> | DiscoveryFailure,
    revalidation?: ResourceRevalidation<JobListCursorToken>
  ) => JobDirectoryListSettlement | undefined;
  selectSoleCompleteJob: () => JobDirectorySelectionChange | undefined;
  selectFromListRef: (
    currentScope: ProjectRequestScope,
    jobRef: JobRef
  ) => JobDirectorySelectionChange | undefined;
  selectCandidate: (
    candidate: SelectedJobState,
    options?: Readonly<{ resetList?: boolean }>
  ) => JobDirectorySelectionChange;
  recordCreatedJob: (
    scope: ProjectRequestScope,
    candidate: SelectedJob,
    selection: "select" | "preserve"
  ) => JobDirectorySelectionChange | undefined;
  beginDetailRead: (
    candidate: SelectedJob
  ) => SelectedJobDetailReadAttempt | undefined;
  beginDetailRefresh: (
    target: JobSelectionTarget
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
  mergeJobSnapshot: (
    scope: ProjectRequestScope,
    snapshot: JobListItem
  ) => JobDirectorySelectionChange;
  removeJob: (
    scope: ProjectRequestScope,
    jobRef: JobRef
  ) => JobDirectorySelectionChange;
  reset: () => JobDirectoryState;
}>;

const initialState: JobDirectoryState = {
  list: { status: "idle" },
  createdJobs: [],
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

function selectedJobOwnsDetailAttempt(
  selected: SelectedJobState,
  attempt: SelectedJobDetailReadAttempt
): selected is SelectedJob {
  return selected !== undefined &&
    selected.observation !== "conflicted" &&
    selected.snapshot === attempt.candidate.snapshot &&
    sameJobSelectionTarget(selected.target, attempt.candidate.target);
}

function reconcileCreatedJobObservations(
  createdJobs: readonly CreatedJobObservation[],
  scope: ProjectRequestScope,
  snapshots: readonly JobListItem[],
  forgetAbsentPins: boolean,
  attempt: JobListReadAttempt
): Readonly<{
  observations: readonly CreatedJobObservation[];
  conflict: boolean;
}> {
  let conflict = false;
  const observations = createdJobs.flatMap((observation) => {
    if (!sameProjectRequestScope(observation.scope, scope)) return [observation];
    if (observation.kind === "pin") {
      return forgetAbsentPins && !snapshots.some(
        (snapshot) => snapshot.jobRef === observation.jobRef
      ) ? [] : [observation];
    }
    const operationOwner = snapshots.find(
      (candidate) =>
        candidate.operationRef === observation.snapshot.operationRef &&
        candidate.jobRef !== observation.jobRef
    );
    if (operationOwner !== undefined) {
      conflict = true;
      return [observation];
    }
    const snapshot = snapshots.find(
      (candidate) => candidate.jobRef === observation.jobRef
    );
    if (snapshot === undefined) {
      if (observation.supersededList === attempt.running) {
        if (!forgetAbsentPins) return [observation];
        const { supersededList: _supersededList, ...settled } = observation;
        return [Object.freeze(settled)];
      }
      if (forgetAbsentPins && observation.observation === "current") {
        const { supersededList: _supersededList, ...retained } = observation;
        return [Object.freeze({
          ...retained,
          observation: "retained" as const
        })];
      }
      return [observation];
    }
    const reconciled = reconcileJobSnapshot(observation.snapshot, snapshot);
    if (reconciled === undefined) {
      conflict = true;
      return [observation];
    }
    return [Object.freeze({
      kind: "pin" as const,
      scope: observation.scope,
      jobRef: observation.jobRef
    })];
  });
  return Object.freeze({ observations: Object.freeze(observations), conflict });
}

export function jobDirectoryItemsForScope(
  directory: Pick<JobDirectoryState, "list" | "createdJobs">,
  scope: ProjectRequestScope
): readonly JobListItem[] {
  const listed = jobListResponseForScope(directory.list, scope)?.jobs ?? [];
  const created = directory.createdJobs.flatMap((observation) => {
    if (!sameProjectRequestScope(observation.scope, scope)) return [];
    const listedSnapshot = listed.find((job) => job.jobRef === observation.jobRef);
    const snapshot = listedSnapshot ?? (
      observation.kind === "unlisted" ? observation.snapshot : undefined
    );
    return snapshot === undefined ? [] : [snapshot];
  });
  const createdRefs = new Set(created.map((job) => job.jobRef));
  return Object.freeze([
    ...created,
    ...listed.filter((job) => !createdRefs.has(job.jobRef))
  ]);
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
    : Object.freeze({
        list,
        createdJobs: current.createdJobs,
        selected: nextSelected,
        detailRead
      });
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
      : current.list.status !== "idle" && sameProjectRequestScope(current.list, scope)
        ? current.list.cursorHistory : [];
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
      ? retainSelectedJobObservation(current.selected, scope) : current.selected;
    const attempt = Object.freeze({ kind: admitted.kind, running });
    return {
      state: Object.freeze({
        list: running,
        createdJobs: admitted.kind === "continuation"
          ? current.createdJobs.map((observation) =>
              observation.kind === "unlisted" &&
                observation.supersededList === current.list
                ? Object.freeze({ ...observation, supersededList: running })
                : observation
            )
          : current.createdJobs,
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
    result: Extract<JobListResult, { status: "success" }> | DiscoveryFailure,
    revalidation: ResourceRevalidation<JobListCursorToken> = {}
  ) => revise<JobDirectoryListSettlement>((current) => {
    if (current.list !== attempt.running) return { state: current };
    const running = attempt.running;
    const scope = jobListRequestScope(running)!;
    let update = jobListUpdateFromResult(
      result,
      scope,
      running.response,
      attempt.kind === "refresh" && result.status === "success"
        ? revalidation.cursorHistory ?? [] : running.cursorHistory,
      running.loadingCursor
    );
    let selected = current.selected;
    let detailRead = current.detailRead;
    const previousSelected = current.selected;
    const previousDetail = current.detailRead;
    const reconciliationSnapshots = result.status === "success" &&
        update.state.status === "success"
      ? update.state.response.jobs
      : result.status === "success"
        ? result.response.jobs
        : [];
    const exhaustiveList = result.status === "success" &&
      update.state.status === "success" &&
      update.state.response.nextCursor === null;
    const createdReconciliation = result.status === "success"
      ? reconcileCreatedJobObservations(
          current.createdJobs,
          scope,
          reconciliationSnapshots,
          exhaustiveList,
          attempt
        )
      : Object.freeze({ observations: current.createdJobs, conflict: false });
    if (result.status === "success") {
      const createdFallbacks = createdReconciliation.conflict
        ? []
        : current.createdJobs.flatMap((observation) =>
            sameProjectRequestScope(observation.scope, scope) &&
              observation.kind === "unlisted" &&
              observation.supersededList === attempt.running &&
              !result.response.jobs.some((job) =>
                job.jobRef === observation.jobRef
              )
              ? [observation.snapshot]
              : []
          );
      const selectedRef = current.selected?.target.selection;
      const selectedAppearsOnCurrentPage = selectedRef !== undefined &&
        result.response.jobs.some((job) => job.jobRef === selectedRef);
      const selectedAppearsInAggregate = selectedRef !== undefined &&
        reconciliationSnapshots.some((job) => job.jobRef === selectedRef);
      const reconciliation = reconcileSelectedJob(
        current.selected,
        scope,
        selectedAppearsInAggregate && !selectedAppearsOnCurrentPage
          ? createdFallbacks
          : [...result.response.jobs, ...createdFallbacks],
        exhaustiveList && !selectedAppearsInAggregate
      );
      selected = reconcileSelectedContent(current.selected, reconciliation.state);
      if (selected !== current.selected) detailRead = { status: "idle" };
      if (reconciliation.conflict || createdReconciliation.conflict) {
        update = jobListUpdateFromResult(
          {
            status: "aggregation-conflict",
            httpStatus: result.httpStatus,
            title: reconciliation.conflict
              ? SELECTED_JOB_IDENTITY_CONFLICT_MESSAGE
              : CREATED_JOB_IDENTITY_CONFLICT_MESSAGE
          },
          scope,
          running.response,
          running.cursorHistory,
          running.loadingCursor
        );
      }
    }
    if (update.state.status === "success") {
      update = { ...update, state: { ...update.state,
        response: { ...update.state.response,
          jobs: reconcileResourceRecords(running.response?.jobs ?? [], update.state.response.jobs, item => item.jobRef) },
        cursorHistory: revalidation.cursorHistory ?? update.state.cursorHistory
      } };
    }
    const list = settleRefreshRecency(
      update.state,
      running,
      update.state.status === "success" && attempt.kind === "refresh",
      now
    );
    const next = Object.freeze({
      list,
      createdJobs: createdReconciliation.conflict
        ? current.createdJobs
        : createdReconciliation.observations.map((observation) =>
            observation.kind === "unlisted" &&
              observation.supersededList === attempt.running &&
              !exhaustiveList
              ? Object.freeze({ ...observation, supersededList: list })
              : observation
          ),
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

  const recordCreatedJob = (
    scope: ProjectRequestScope,
    candidate: SelectedJob,
    selection: "select" | "preserve"
  ) => revise<JobDirectorySelectionChange>((current) => {
    if (
      !sameProjectRequestScope(candidate.target.scope, scope) ||
      candidate.snapshot.projectRef !== scope.projectRef
    ) return { state: current };
    const visibleJobs = jobDirectoryItemsForScope(current, scope);
    const sameRef = visibleJobs.find(
      (known) => known.jobRef === candidate.snapshot.jobRef
    );
    if (visibleJobs.some((known) =>
      known.operationRef === candidate.snapshot.operationRef &&
      known.jobRef !== candidate.snapshot.jobRef
    )) return { state: current };
    const snapshot = sameRef === undefined
      ? candidate.snapshot
      : reconcileJobSnapshot(sameRef, candidate.snapshot);
    if (snapshot === undefined) return { state: current };
    const selected = selection === "select"
      ? selectJobDirectoryCandidate(current, Object.freeze({
          ...candidate,
          snapshot
        }))
      : {
          state: current,
          change: selectionChange(
            current.selected,
            current.selected,
            current.detailRead,
            current.detailRead
          )
        };
    const supersededList = current.list.status === "running" &&
        sameProjectRequestScope(current.list, scope)
      ? current.list
      : undefined;
    const observation: CreatedJobObservation = Object.freeze({
      kind: "unlisted" as const,
      scope,
      jobRef: snapshot.jobRef,
      observation: "current" as const,
      ...(supersededList === undefined ? {} : { supersededList }),
      snapshot
    });
    const createdJobs = Object.freeze([
      observation,
      ...current.createdJobs.filter((known) =>
        !sameProjectRequestScope(known.scope, scope) ||
        known.jobRef !== snapshot.jobRef
      )
    ]);
    return {
      state: Object.freeze({ ...selected.state, createdJobs }),
      result: selected.change
    };
  });

  const selectFromListRef = (
    currentScope: ProjectRequestScope,
    jobRef: JobRef
  ) => revise<JobDirectorySelectionChange>((current) => {
    const snapshot = jobDirectoryItemsForScope(current, currentScope).find(
      (job) => job.jobRef === jobRef
    );
    if (snapshot === undefined) return { state: current };
    const unlistedCreatedJob = current.createdJobs.find((observation) =>
      sameProjectRequestScope(observation.scope, currentScope) &&
      observation.jobRef === jobRef &&
      observation.kind === "unlisted"
    );
    const selected = selectJobDirectoryCandidate(
      current,
      selectJobSnapshot(
        currentScope,
        snapshot,
        unlistedCreatedJob?.kind === "unlisted"
          ? unlistedCreatedJob.observation
          : retainedJobObservation(current.list, currentScope)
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

  const startDetailAttempt = (
    current: JobDirectoryState,
    candidate: SelectedJob
  ) => {
    if (
      current.selected !== candidate ||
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
  };
  const beginDetailRead = (candidate: SelectedJob) =>
    revise<SelectedJobDetailReadAttempt>((current) =>
      candidate.specification === undefined
        ? startDetailAttempt(current, candidate)
        : { state: current }
    );
  const beginDetailRefresh = (target: JobSelectionTarget) =>
    revise<SelectedJobDetailReadAttempt>((current) => {
      const candidate = current.selected;
      return candidate !== undefined &&
          sameJobSelectionTarget(candidate.target, target)
        ? startDetailAttempt(current, candidate)
        : { state: current };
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
    const selected = reconcileSelectedContent(current.selected, reselectJobSnapshot(current.selected, admitted));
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

  /** A newer accepted point fact invalidates pre-update reads, including pages not yet observed. */
  const mergeJobSnapshot = (
    scope: ProjectRequestScope,
    snapshot: JobListItem
  ) =>
    revise<JobDirectorySelectionChange>((current) => {
      const createdJobKnown = current.createdJobs.some((observation) =>
        sameProjectRequestScope(observation.scope, scope) &&
        observation.jobRef === snapshot.jobRef &&
        observation.kind === "unlisted"
      );
      const listedJobKnown = jobListResponseForScope(current.list, scope)?.jobs
        .some((known) => known.jobRef === snapshot.jobRef) ?? false;
      const currentListScope = jobListRequestScope(current.list);
      const sameListScope = currentListScope !== undefined &&
        sameProjectRequestScope(currentListScope, scope);
      // An older response may contain an unseen created row and overwrite its newer retained snapshot.
      const interruptedList = current.list.status === "running" && sameListScope
        ? snapshot.state === "cancelled" && (listedJobKnown || !createdJobKnown)
          ? markRetainedJobCancelled(current.list, snapshot.jobRef)
          : interruptJobListRead(current.list)
        : current.list;
      const list = listedJobKnown
        ? mergeRetainedJobSnapshot(interruptedList, snapshot) ?? interruptedList
        : createdJobKnown || !sameListScope || current.list.status === "running"
          ? interruptedList
          : { status: "idle" as const };
      const selected = current.selected !== undefined &&
          sameProjectRequestScope(current.selected.target.scope, scope)
        ? replaceSelectedJobSnapshot(current.selected, snapshot)
        : current.selected;
      const createdJobs = current.createdJobs.map((observation) => {
        if (
          !sameProjectRequestScope(observation.scope, scope) ||
          observation.jobRef !== snapshot.jobRef ||
          observation.kind !== "unlisted"
        ) return observation;
        const reconciled = reconcileJobSnapshot(
          observation.snapshot,
          snapshot
        );
        return reconciled === undefined ||
            reconciled === observation.snapshot
          ? observation
          : Object.freeze({
              ...observation,
              snapshot: reconciled
            });
      });
      const detailRead = selected === current.selected
        ? current.detailRead
        : { status: "idle" as const };
      return {
        state: Object.freeze({ list, createdJobs, selected, detailRead }),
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
        state: Object.freeze({
          list,
          createdJobs: current.createdJobs.filter((observation) =>
            !sameProjectRequestScope(observation.scope, scope) ||
            observation.jobRef !== jobRef
          ),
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

  const reset = () => state.revise(() => Object.freeze(initialState));

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    beginListRead,
    ownsListRead,
    completeListRead,
    selectSoleCompleteJob,
    selectFromListRef,
    selectCandidate,
    recordCreatedJob,
    beginDetailRead,
    beginDetailRefresh,
    ownsDetailRead,
    recordDetailSuccess,
    recordDetailFailure,
    mergeJobSnapshot,
    removeJob,
    reset
  });
}

function reconcileSelectedContent(accepted: SelectedJobState, candidate: SelectedJobState): SelectedJobState {
  if (accepted === undefined || candidate === undefined) return candidate;
  return reconcileResourceValue(accepted, { ...candidate,
    snapshot: reconcileResourceValue(accepted.snapshot, candidate.snapshot),
    ...(candidate.specification === undefined ? {} : {
      specification: reconcileResourceValue(accepted.specification ?? candidate.specification, candidate.specification)
    })
  });
}
