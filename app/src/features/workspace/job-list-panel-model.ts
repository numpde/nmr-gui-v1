import type { JobListSuccess } from "../../api/job-list";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { JobRef } from "../../api/job-ref";
import type { JobState } from "../../api/job-state";
import type { ProjectRef } from "../../api/project-ref";
import {
  jobListPageTarget,
  jobListRequestScope,
  type JobListState
} from "./job-list-state";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import type { JobDescriptionUpdateState } from "./job-description-update-state";
import {
  jobListReadAdmission,
  type JobListReadAdmission
} from "./job-list-read-admission";
import { JOB_DIRECTORY_LABELS, PROJECT_DIRECTORY_LABELS } from "./directory-presentation";

export type JobListItemView = Readonly<{
  jobRef: JobRef;
  description: string;
  createdAt: string;
  analysisKindRef: AnalysisKindRef;
  state: JobState;
}>;

type JobListHeaderScopeView =
  | Readonly<{ kind: "message"; message: string }>
  | Readonly<{ kind: "selected-project"; projectRef: ProjectRef }>;

type JobListFailureView = Readonly<{
  message: string;
  command: "refresh" | "continue";
  label: string;
}>;

export type JobListPanelModel = Readonly<{
  readBlocked: boolean;
  header: Readonly<{
    busy: boolean;
    lastRefreshedAt: string | null;
    context: JobListHeaderScopeView;
  }>;
  body:
    | Readonly<{ kind: "idle" }>
    | Readonly<{ kind: "initial-loading"; message: string }>
    | Readonly<{
        kind: "content";
        failure: JobListFailureView | null;
        summaryMessage: string;
        items: readonly JobListItemView[];
        selectedJobRef: JobRef | null;
        selectionDisabled: boolean;
        continuation: Readonly<{ state: "ready" | "busy" }> | null;
      }>;
}>;

export type JobListPanelModelInput = Readonly<{
  state: JobListState;
  currentScope: ProjectRequestScope | undefined;
  selectedJobRef: JobRef | null;
  selectionDisabled: boolean;
  descriptionUpdate: JobDescriptionUpdateState;
}>;

function failureMessage(
  state: Exclude<JobListState, { status: "idle" | "running" | "success" }>
): string {
  switch (state.status) {
    case "invalid":
      return state.message;
    case "authentication-failure":
      return `Authentication failure (${state.httpStatus}): ${state.title}`;
    case "problem":
      return `Problem (${state.httpStatus}): ${state.title}`;
    case "malformed-success":
      return `Malformed job-list response (${state.httpStatus}): ${state.title}`;
    case "aggregation-conflict":
      return `Job-list conflict (${state.httpStatus}): ${state.title}`;
    case "network-error":
      return `Network error: ${state.message}`;
    case "timeout":
      return state.message;
    case "response-too-large":
      return `${state.message} (${state.httpStatus})`;
  }
}

function headerScope(
  read: JobListReadAdmission,
  currentScope: ProjectRequestScope | undefined
): JobListHeaderScopeView {
  if (read.status === "blocked") {
    if (read.reason === "description-mutating") {
      return Object.freeze({
        kind: "message",
        message: "Finish updating the description before loading Jobs."
      });
    }
  }
  return currentScope === undefined
    ? Object.freeze({ kind: "message", message: PROJECT_DIRECTORY_LABELS.noSelection })
    : Object.freeze({
        kind: "selected-project",
        projectRef: currentScope.projectRef
      });
}

function retainedResponse(state: JobListState): JobListSuccess | null {
  if (state.status === "success" || state.status === "running") {
    return state.response;
  }
  return "response" in state ? state.response ?? null : null;
}

function summaryMessage(
  state: Exclude<JobListState, { status: "idle" }>,
  response: JobListSuccess | null,
  failure: string | null,
  retryIsContinuation: boolean
): string {
  const count = response?.jobs.length ?? 0;
  if (state.status === "running" && state.loadingCursor !== undefined) {
    return `Loading more jobs. ${count} already loaded.`;
  }
  if (state.status === "running") {
    return `Refreshing jobs. ${count} previously loaded job${
      count === 1 ? " remains" : "s remain"
    } visible.`;
  }
  if (failure !== null && response !== null && retryIsContinuation) {
    return `The next page could not be loaded. ${count} job${
      count === 1 ? " remains" : "s remain"
    } visible.`;
  }
  if (failure !== null && response !== null) {
    return `${count} previously loaded job${
      count === 1 ? " remains" : "s remain"
    } visible.`;
  }
  return count === 0 ? JOB_DIRECTORY_LABELS.empty : `${count} job${count === 1 ? "" : "s"}.`;
}

export function jobListPanelModel({
  state,
  currentScope,
  selectedJobRef,
  selectionDisabled,
  descriptionUpdate
}: JobListPanelModelInput): JobListPanelModel {
  const read = jobListReadAdmission(state, descriptionUpdate, currentScope);
  const publishedScope = jobListRequestScope(state);
  const visibleState = state.status === "idle" ||
      (publishedScope !== undefined &&
        currentScope !== undefined &&
        sameProjectRequestScope(publishedScope, currentScope))
    ? state
    : { status: "idle" as const };
  const header = Object.freeze({
    busy: visibleState.status === "running" &&
      visibleState.loadingCursor === undefined,
    lastRefreshedAt: visibleState.status === "idle"
      ? null
      : visibleState.lastRefreshedAt ?? null,
    context: headerScope(read, currentScope)
  });
  const readBlocked = read.status === "blocked";
  if (visibleState.status === "idle") {
    return Object.freeze({
      readBlocked,
      header,
      body: Object.freeze({ kind: "idle" })
    });
  }
  if (visibleState.status === "running" && visibleState.response === null) {
    return Object.freeze({
      readBlocked,
      header,
      body: Object.freeze({
        kind: "initial-loading",
        message: JOB_DIRECTORY_LABELS.loading
      })
    });
  }
  const response = retainedResponse(visibleState);
  const message = visibleState.status === "success" ||
      visibleState.status === "running"
    ? null
    : failureMessage(visibleState);
  const page = jobListPageTarget(visibleState);
  const retryIsContinuation = page?.kind === "continuation";
  const failure = message === null
    ? null
    : Object.freeze({
        message,
        command: retryIsContinuation ? "continue" as const : "refresh" as const,
        label: retryIsContinuation
          ? "Retry loading more jobs" as const
          : "Retry jobs" as const
      });
  const items = Object.freeze((response?.jobs ?? []).map((job) => Object.freeze({
    jobRef: job.jobRef,
    description: job.description,
    createdAt: job.createdAt,
    analysisKindRef: job.analysisKindRef,
    state: job.state
  })));
  const continuation = visibleState.status === "success" &&
      visibleState.response.nextCursor !== null
    ? Object.freeze({ state: "ready" as const })
    : visibleState.status === "running" &&
        visibleState.loadingCursor !== undefined
      ? Object.freeze({ state: "busy" as const })
      : null;
  return Object.freeze({
    readBlocked,
    header,
    body: Object.freeze({
      kind: "content" as const,
      failure,
      summaryMessage: summaryMessage(
        visibleState,
        response,
        message,
        retryIsContinuation
      ),
      items,
      selectedJobRef,
      selectionDisabled,
      continuation
    })
  });
}
