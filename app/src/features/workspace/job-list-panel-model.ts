import type { JobListSuccess } from "../../api/job-list";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { JobRef } from "../../api/job-ref";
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
import { stateSentence } from "./state-display";

export type JobListRefreshBlockReason =
  | "project-required"
  | "list-running"
  | "description-mutating";

export type JobListRefreshView =
  | Readonly<{ status: "ready" }>
  | Readonly<{
      status: "blocked";
      reason: JobListRefreshBlockReason;
    }>;

export function jobListRefreshView(
  admission:
    | Readonly<{ status: "ready" }>
    | Readonly<{
        status: "blocked";
        reason: JobListRefreshBlockReason;
      }>
): JobListRefreshView {
  return admission.status === "ready"
    ? Object.freeze({ status: "ready" })
    : Object.freeze({ status: "blocked", reason: admission.reason });
}

export type JobListItemView = Readonly<{
  jobRef: JobRef;
  description: string;
  createdAt: string;
  analysisKindRef: AnalysisKindRef;
  state: string;
}>;

type JobListHeaderScopeView =
  | Readonly<{ kind: "message"; message: string }>
  | Readonly<{ kind: "selected-project"; projectRef: ProjectRef }>;

type JobListFailureView = Readonly<{
  message: string;
  command: "refresh" | "continue";
  label: "Retry jobs" | "Retry loading more jobs";
}>;

export type JobListPanelModel = Readonly<{
  header: Readonly<{
    actionLabel: "Load jobs" | "Refresh jobs";
    blocked: boolean;
    busy: boolean;
    context: JobListHeaderScopeView;
  }>;
  body:
    | Readonly<{ kind: "idle" }>
    | Readonly<{ kind: "initial-loading"; message: "Loading jobs." }>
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
  selectedProjectRef: ProjectRef | null;
  refresh: JobListRefreshView;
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
  refresh: JobListRefreshView,
  selectedProjectRef: ProjectRef | null
): JobListHeaderScopeView {
  if (refresh.status === "blocked") {
    if (refresh.reason === "description-mutating") {
      return Object.freeze({
        kind: "message",
        message: "Finish preparing the description update before refreshing Jobs."
      });
    }
    if (refresh.reason === "list-running") {
      return Object.freeze({
        kind: "message",
        message: "Wait for the current Jobs request to finish."
      });
    }
  }
  return selectedProjectRef === null
    ? Object.freeze({ kind: "message", message: "No project selected." })
    : Object.freeze({ kind: "selected-project", projectRef: selectedProjectRef });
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
  return count === 0 ? "No jobs." : `${count} job${count === 1 ? "" : "s"}.`;
}

export function jobListPanelModel({
  state,
  currentScope,
  selectedJobRef,
  selectionDisabled,
  selectedProjectRef,
  refresh
}: JobListPanelModelInput): JobListPanelModel {
  const publishedScope = jobListRequestScope(state);
  const visibleState = state.status === "idle" ||
      (publishedScope !== undefined &&
        currentScope !== undefined &&
        sameProjectRequestScope(publishedScope, currentScope))
    ? state
    : { status: "idle" as const };
  const header = Object.freeze({
    actionLabel: visibleState.status === "idle"
      ? "Load jobs" as const
      : "Refresh jobs" as const,
    blocked: refresh.status === "blocked",
    busy: visibleState.status === "running" &&
      visibleState.loadingCursor === undefined,
    context: headerScope(refresh, selectedProjectRef)
  });
  if (visibleState.status === "idle") {
    return Object.freeze({ header, body: Object.freeze({ kind: "idle" }) });
  }
  if (visibleState.status === "running" && visibleState.response === null) {
    return Object.freeze({
      header,
      body: Object.freeze({
        kind: "initial-loading",
        message: "Loading jobs." as const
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
    state: stateSentence(job.state)
  })));
  const continuation = visibleState.status === "success" &&
      visibleState.response.nextCursor !== null
    ? Object.freeze({ state: "ready" as const })
    : visibleState.status === "running" &&
        visibleState.loadingCursor !== undefined
      ? Object.freeze({ state: "busy" as const })
      : null;
  return Object.freeze({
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
