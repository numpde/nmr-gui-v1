import type {
  JobListItem,
  JobListResult,
  JobListSuccess
} from "../../api/job-list";
import type { JobRef } from "../../api/job-ref";
import {
  cancelledJobSnapshot,
  reconcileJobSnapshot
} from "../../api/job-snapshot";
import type { JobListCursorToken } from "../../api/list-cursor-token";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import {
  jobSelectionTarget,
  type JobSelectionTarget
} from "./job-request-scope";
import {
  advanceCursorHistory,
  pageTarget,
  type PageTarget,
  type ReadTarget
} from "./page-target";
import {
  admitSelectionTarget
} from "./selection-target";
import type { DiscoveryFailure } from "./discovery-failure";
import type { ReadUpdate } from "./read-update";
import type { RefreshRecency } from "./refresh-recency";

type RetainedJobPage =
  | { response?: JobListSuccess; retryCursor?: never }
  | { response: JobListSuccess; retryCursor: JobListCursorToken };

type RunningJobList =
  | {
      status: "running";
      response: JobListSuccess | null;
      cursorHistory: readonly JobListCursorToken[];
      loadingCursor?: never;
    }
  | {
      status: "running";
      response: JobListSuccess;
      cursorHistory: readonly JobListCursorToken[];
      loadingCursor: JobListCursorToken;
    };

export type JobListPageTarget = PageTarget<
  ProjectRequestScope,
  JobListCursorToken
>;
export type JobListReadTarget = ReadTarget<
  ProjectRequestScope,
  JobListCursorToken
>;
type JobListTransitionResult =
  | Extract<JobListResult, { status: "success" }>
  | DiscoveryFailure;
const JOB_LIST_REFRESH_INTERRUPTED_MESSAGE =
  "Job refresh was interrupted after cancellation committed. Refresh Jobs to confirm the current list.";
const JOB_LIST_DELETION_INTERRUPTED_MESSAGE =
  "Job refresh was interrupted after deletion committed. Refresh Jobs to confirm the current list.";
type JobListFailure = ProjectRequestScope & RetainedJobPage & (
  | { status: "invalid"; message: string }
  | { status: "authentication-failure"; httpStatus: 401; title: string }
  | {
      status:
        | "problem"
        | "malformed-success"
        | "aggregation-conflict";
      httpStatus: number;
      title: string;
    }
  | { status: "timeout" | "network-error"; message: string }
  | { status: "response-too-large"; httpStatus: number; message: string }
) & { cursorHistory: readonly JobListCursorToken[] };

export type JobListState =
  | { status: "idle" }
  | (RefreshRecency & (
      | (ProjectRequestScope & RunningJobList)
      | (ProjectRequestScope & {
          status: "success";
          httpStatus: 200;
          response: JobListSuccess;
          cursorHistory: readonly JobListCursorToken[];
        })
      | JobListFailure
    ));

export function runningJobList(
  scope: ProjectRequestScope,
  response: JobListSuccess | null,
  cursorHistory: readonly JobListCursorToken[],
  cursor?: JobListCursorToken
): JobListState {
  if (cursor === undefined) {
    return { status: "running", ...scope, response, cursorHistory };
  }
  if (response === null) {
    throw new Error("Job-list continuation requires retained response evidence.");
  }
  return {
    status: "running",
    ...scope,
    response,
    cursorHistory,
    loadingCursor: cursor
  };
}

export function retainedJobPage(
  response: JobListSuccess | null,
  cursor?: JobListCursorToken
): RetainedJobPage {
  if (cursor !== undefined) {
    if (response === null) {
      throw new Error("Job-list retry requires retained response evidence.");
    }
    return { response, retryCursor: cursor };
  }
  return response === null ? {} : { response };
}

export function isCurrentJobList(
  state: JobListState,
  currentScope: ProjectRequestScope | undefined
): state is Extract<JobListState, { status: "success" }> {
  const scope = jobListRequestScope(state);
  return state.status === "success" &&
    scope !== undefined &&
    currentScope !== undefined &&
    sameProjectRequestScope(scope, currentScope);
}

export function retainedJobObservation(
  state: JobListState,
  scope: ProjectRequestScope
): "current" | "retained" {
  const publishedScope = jobListRequestScope(state);
  return publishedScope !== undefined &&
      sameProjectRequestScope(publishedScope, scope) &&
      (state.status === "success" ||
        (state.status === "running" && state.loadingCursor !== undefined) ||
        ("retryCursor" in state && state.retryCursor !== undefined))
    ? "current"
    : "retained";
}

export function jobListRequestScope(
  state: JobListState
): ProjectRequestScope | undefined {
  if (!("projectRef" in state)) return undefined;
  if (
    "response" in state &&
    state.response != null &&
    !jobListResponseMatchesProject(state.response, state.projectRef)
  ) {
    return undefined;
  }
  return {
    apiOrigin: state.apiOrigin,
    credentialRevision: state.credentialRevision,
    principalRef: state.principalRef,
    projectRef: state.projectRef
  };
}

export function jobListResponseForScope(
  state: JobListState,
  scope: ProjectRequestScope
): JobListSuccess | null {
  const publishedScope = jobListRequestScope(state);
  if (
    publishedScope === undefined ||
    !sameProjectRequestScope(publishedScope, scope) ||
    !("response" in state)
  ) {
    return null;
  }
  return state.response ?? null;
}

export function jobListResponseMatchesProject(
  response: JobListSuccess,
  projectRef: string
): boolean {
  return response.projectRef === projectRef &&
    response.jobs.every((job) => job.projectRef === projectRef);
}

export function jobListPageTarget(
  state: JobListState
): JobListPageTarget | undefined {
  if (state.status === "idle" || state.status === "running") return undefined;
  const cursor = state.status === "success"
    ? state.response.nextCursor
    : "retryCursor" in state
      ? state.retryCursor
      : undefined;
  return pageTarget(jobListRequestScope(state), cursor, state.cursorHistory);
}

export function retainedJobSelectionTarget(
  state: JobListState,
  selection: JobRef
): JobSelectionTarget | undefined {
  const scope = jobListRequestScope(state);
  if (scope === undefined || !("response" in state) || state.response == null) {
    return undefined;
  }
  return state.response.jobs.some((job) => job.jobRef === selection)
    ? jobSelectionTarget(scope, selection)
    : undefined;
}

export function admitJobSelection(
  state: JobListState,
  currentScope: ProjectRequestScope,
  candidate: JobSelectionTarget
): JobSelectionTarget | undefined {
  return admitSelectionTarget(
    retainedJobSelectionTarget(state, candidate.selection),
    currentScope,
    candidate,
    sameProjectRequestScope
  );
}

export function jobListUpdateFromResult(
  result: JobListTransitionResult,
  scope: ProjectRequestScope,
  previousResponse: JobListSuccess | null,
  cursorHistory: readonly JobListCursorToken[],
  retryCursor?: JobListCursorToken
): ReadUpdate<JobListState> {
  const retained = retainedJobPage(previousResponse, retryCursor);
  if (result.status !== "success") {
    return {
      state: { ...result, ...scope, ...retained, cursorHistory },
      rejection: result.status === "aggregation-conflict"
        ? {
            cause: "aggregation-conflict",
            responseStatus: result.httpStatus,
            message: result.title
          }
        : null
    };
  }
  if (!jobListResponseMatchesProject(result.response, scope.projectRef)) {
    const rejection = {
      cause: "malformed-response" as const,
      responseStatus: result.httpStatus,
      message: "Job-list response Project did not match the request."
    };
    return {
      state: {
        status: "malformed-success",
        ...scope,
        httpStatus: result.httpStatus,
        title: rejection.message,
        ...retained,
        cursorHistory
      },
      rejection
    };
  }
  const advancedHistory = advanceCursorHistory(
    cursorHistory,
    retryCursor,
    result.response.nextCursor
  );
  if (advancedHistory === undefined) {
    const rejection = {
      cause: "malformed-response" as const,
      responseStatus: result.httpStatus,
      message: "Job-list response repeated an already consumed cursor."
    };
    return {
      state: {
        status: "malformed-success",
        ...scope,
        httpStatus: result.httpStatus,
        title: rejection.message,
        ...retained,
        cursorHistory
      },
      rejection
    };
  }
  const jobs = reconcileJobListItems(
    previousResponse?.jobs ?? [],
    result.response.jobs,
    retryCursor !== undefined
  );
  if (jobs === undefined) {
    const rejection = {
      cause: "aggregation-conflict" as const,
      responseStatus: result.httpStatus,
      message: "Conflicting Job metadata was returned."
    };
    return {
      state: {
        status: "aggregation-conflict",
        ...scope,
        httpStatus: result.httpStatus,
        title: rejection.message,
        ...retained,
        cursorHistory
      },
      rejection
    };
  }
  return {
    state: {
      ...result,
      ...scope,
      response: Object.freeze({ ...result.response, jobs }),
      cursorHistory: advancedHistory
    },
    rejection: null
  };
}

export function markRetainedJobCancelled(
  state: JobListState,
  jobRef: JobRef
): JobListState {
  if (state.status === "idle") return state;
  const response = state.response;
  if (response === null || response === undefined) {
    return state.status === "running"
      ? {
          status: "invalid",
          apiOrigin: state.apiOrigin,
          credentialRevision: state.credentialRevision,
          principalRef: state.principalRef,
          projectRef: state.projectRef,
          message: JOB_LIST_REFRESH_INTERRUPTED_MESSAGE,
          cursorHistory: state.cursorHistory
        }
      : state;
  }
  const jobs = Object.freeze(response.jobs.map((job) =>
    job.jobRef === jobRef ? cancelledJobSnapshot(job) : job
  ));
  const patchedResponse = Object.freeze({ ...response, jobs });
  if (state.status === "running") {
    const scope = {
      apiOrigin: state.apiOrigin,
      credentialRevision: state.credentialRevision,
      principalRef: state.principalRef,
      projectRef: state.projectRef
    };
    return state.loadingCursor === undefined
      ? {
          status: "invalid",
          ...scope,
          message: JOB_LIST_REFRESH_INTERRUPTED_MESSAGE,
          response: patchedResponse,
          cursorHistory: state.cursorHistory
        }
      : {
          status: "invalid",
          ...scope,
          message:
            "Loading more Jobs was interrupted after cancellation committed. Retry loading more Jobs to continue.",
          response: patchedResponse,
          retryCursor: state.loadingCursor,
          cursorHistory: state.cursorHistory
        };
  }
  return { ...state, response: patchedResponse };
}

export function removeRetainedJob(
  state: JobListState,
  jobRef: JobRef
): JobListState {
  if (state.status === "idle" || state.response == null) return state;
  const jobs = Object.freeze(
    state.response.jobs.filter((job) => job.jobRef !== jobRef)
  );
  if (jobs.length === state.response.jobs.length) return state;
  const response = Object.freeze({ ...state.response, jobs });
  if (state.status !== "running") return { ...state, response };
  const scope = {
    apiOrigin: state.apiOrigin,
    credentialRevision: state.credentialRevision,
    principalRef: state.principalRef,
    projectRef: state.projectRef
  };
  return state.loadingCursor === undefined
    ? {
        status: "invalid",
        ...scope,
        message: JOB_LIST_DELETION_INTERRUPTED_MESSAGE,
        response,
        cursorHistory: state.cursorHistory
      }
    : {
        status: "invalid",
        ...scope,
        message:
          "Loading more Jobs was interrupted after deletion committed. Retry loading more Jobs to continue.",
        response,
        retryCursor: state.loadingCursor,
        cursorHistory: state.cursorHistory
      };
}

/** Interrupt a superseded list lease, retaining known rows and continuation lineage for explicit retry. */
export function interruptJobListRead(
  state: Extract<JobListState, { status: "running" }>
): Extract<JobListState, { status: "invalid" }> {
  const { status: _status, loadingCursor, response, ...retained } = state;
  return { ...retained, status: "invalid",
    message: "The Job list read was interrupted by a confirmed Job update. Refresh Jobs to continue.",
    ...retainedJobPage(response, loadingCursor) };
}

/** A confirmed point update supersedes an older list lease; retain its rows and retry cursor. */
export function mergeRetainedJobSnapshot(
  state: JobListState,
  job: JobListItem
): JobListState | undefined {
  if (
    state.status === "idle" ||
    state.response === null ||
    state.response === undefined ||
    !state.response.jobs.some((known) => known.jobRef === job.jobRef)
  ) {
    return undefined;
  }
  const jobs = reconcileJobListItems(state.response.jobs, [job], true);
  if (jobs === undefined) return undefined;
  const response = Object.freeze({ ...state.response, jobs });
  if (state.status !== "running") return { ...state, response };
  // Replacing only the running payload would lose its owner without admitting a retry.
  return { ...interruptJobListRead(state), response };
}

function reconcileJobListItems(
  previous: readonly JobListItem[],
  incoming: readonly JobListItem[],
  appendPage: boolean
): readonly JobListItem[] | undefined {
  const previousByRef = new Map(previous.map((job) => [job.jobRef, job]));
  const previousByOperationRef = new Map(
    previous.map((job) => [job.operationRef, job])
  );
  const reconciled = appendPage ? [...previous] : [];
  const indices = new Map(reconciled.map((job, index) => [job.jobRef, index]));
  const operationOwners = new Map(
    reconciled.map((job) => [job.operationRef, job.jobRef])
  );
  for (const job of incoming) {
    const prior = previousByRef.get(job.jobRef);
    const priorOperationOwner = previousByOperationRef.get(job.operationRef);
    if (
      (priorOperationOwner !== undefined &&
        priorOperationOwner.jobRef !== job.jobRef) ||
      (operationOwners.has(job.operationRef) &&
        operationOwners.get(job.operationRef) !== job.jobRef)
    ) return undefined;
    const index = indices.get(job.jobRef);
    const known = index === undefined ? prior : reconciled[index];
    const next = known === undefined ? job : reconcileJobSnapshot(known, job);
    if (next === undefined) return undefined;
    if (index === undefined) {
      indices.set(job.jobRef, reconciled.length);
      operationOwners.set(job.operationRef, job.jobRef);
      reconciled.push(next);
    } else {
      reconciled[index] = next;
    }
  }
  return Object.freeze(reconciled);
}
