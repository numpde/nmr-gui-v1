import type { JobListSuccess } from "../../api/job-list";
import type { JobListCursorToken } from "../../api/list-cursor-token";
import type { ResourceRef } from "../../api/resource-ref";

type RetainedJobPage =
  | { response?: JobListSuccess; retryCursor?: never }
  | { response: JobListSuccess; retryCursor: JobListCursorToken };

type RunningJobList =
  | {
      status: "running";
      response: JobListSuccess | null;
      loadingCursor?: never;
    }
  | {
      status: "running";
      response: JobListSuccess;
      loadingCursor: JobListCursorToken;
    };

export type JobListRequestScope = Readonly<{
  apiOrigin: string;
  projectRef: ResourceRef;
}>;

export type JobListPageTarget = JobListRequestScope & Readonly<{
  cursor: JobListCursorToken;
}>;

type JobListFailure = JobListRequestScope & RetainedJobPage & (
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
);

export type JobListState =
  | { status: "idle" }
  | { status: "not-ready"; message: string }
  | (JobListRequestScope & RunningJobList)
  | (JobListRequestScope & {
      status: "success";
      httpStatus: number;
      response: JobListSuccess;
    })
  | JobListFailure;

export function runningJobList(
  scope: JobListRequestScope,
  response: JobListSuccess | null,
  cursor?: JobListCursorToken
): JobListState {
  if (cursor === undefined) {
    return { status: "running", ...scope, response };
  }
  if (response === null) {
    throw new Error("Job-list continuation requires retained response evidence.");
  }
  return {
    status: "running",
    ...scope,
    response,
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
  apiOrigin: string,
  projectRef: ResourceRef | null
): state is Extract<JobListState, { status: "success" }> {
  const scope = jobListRequestScope(state);
  return state.status === "success" &&
    scope?.apiOrigin === apiOrigin &&
    scope.projectRef === projectRef;
}

export function jobListRequestScope(
  state: JobListState
): JobListRequestScope | undefined {
  if (!("projectRef" in state)) return undefined;
  if (
    "response" in state &&
    state.response != null &&
    state.response.projectRef !== state.projectRef
  ) {
    return undefined;
  }
  return { apiOrigin: state.apiOrigin, projectRef: state.projectRef };
}

export function jobListPageTarget(
  state: JobListState
): JobListPageTarget | undefined {
  const scope = jobListRequestScope(state);
  if (scope === undefined || state.status === "running") {
    return undefined;
  }
  const cursor = state.status === "success"
    ? state.response.nextCursor
    : "retryCursor" in state
      ? state.retryCursor
      : undefined;
  return cursor === null || cursor === undefined
    ? undefined
    : { ...scope, cursor };
}

export function admitJobListPage(
  state: JobListState,
  currentScope: JobListRequestScope,
  candidate: JobListPageTarget
): JobListPageTarget | undefined {
  const published = jobListPageTarget(state);
  if (
    published === undefined ||
    published.apiOrigin !== currentScope.apiOrigin ||
    published.projectRef !== currentScope.projectRef ||
    candidate.apiOrigin !== published.apiOrigin ||
    candidate.projectRef !== published.projectRef ||
    candidate.cursor !== published.cursor
  ) {
    return undefined;
  }
  return published;
}
