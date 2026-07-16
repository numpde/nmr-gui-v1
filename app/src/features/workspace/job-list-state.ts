import type { JobListSuccess } from "../../api/job-list";
import type { JobRef } from "../../api/job-ref";
import type { JobListCursorToken } from "../../api/list-cursor-token";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import {
  pageTarget,
  type PageTarget,
  type ReadTarget
} from "./page-target";
import {
  admitSelectionTarget,
  selectionTarget,
  type SelectionTarget
} from "./selection-target";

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

export type JobListPageTarget = PageTarget<
  ProjectRequestScope,
  JobListCursorToken
>;
export type JobListReadTarget = ReadTarget<
  ProjectRequestScope,
  JobListCursorToken
>;
export type JobSelectionTarget = SelectionTarget<ProjectRequestScope, JobRef>;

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
);

export type JobListState =
  | { status: "idle" }
  | (ProjectRequestScope & RunningJobList)
  | (ProjectRequestScope & {
      status: "success";
      httpStatus: number;
      response: JobListSuccess;
    })
  | JobListFailure;

export function runningJobList(
  scope: ProjectRequestScope,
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
  currentScope: ProjectRequestScope | undefined
): state is Extract<JobListState, { status: "success" }> {
  const scope = jobListRequestScope(state);
  return state.status === "success" &&
    scope !== undefined &&
    currentScope !== undefined &&
    sameProjectRequestScope(scope, currentScope);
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
  const scope = jobListRequestScope(state);
  if (scope === undefined || state.status === "running") {
    return undefined;
  }
  const cursor = state.status === "success"
    ? state.response.nextCursor
    : "retryCursor" in state
      ? state.retryCursor
      : undefined;
  return pageTarget(scope, cursor);
}

export function jobSelectionTarget(
  state: JobListState,
  selection: JobRef
): JobSelectionTarget | undefined {
  const scope = jobListRequestScope(state);
  if (scope === undefined || !("response" in state) || state.response == null) {
    return undefined;
  }
  return state.response.jobs.some((job) => job.jobRef === selection)
    ? selectionTarget(scope, selection)
    : undefined;
}

export function admitJobSelection(
  state: JobListState,
  currentScope: ProjectRequestScope,
  candidate: JobSelectionTarget
): JobSelectionTarget | undefined {
  return admitSelectionTarget(
    jobSelectionTarget(state, candidate.selection),
    currentScope,
    candidate,
    sameProjectRequestScope
  );
}
