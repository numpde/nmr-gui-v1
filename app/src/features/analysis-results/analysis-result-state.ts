import type { AnalysisResultListItem } from "../../api/job-analysis-result-list";
import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { AnalysisResultListCursorToken } from "../../api/list-cursor-token";
import {
  pageTarget,
  type PageTarget,
  type ReadTarget
} from "../workspace/page-target";
import {
  jobRequestScope,
  sameJobRequestScope,
  type JobRequestScope
} from "../workspace/job-request-scope";

type AnalysisResultFailure = JobRequestScope & {
  status: "error";
  message: string;
  results: AnalysisResultListItem[];
  retryCursor?: AnalysisResultListCursorToken;
};

export type AnalysisResultListState =
  | { status: "idle" }
  | (JobRequestScope & (
      | {
          status: "running";
          results: AnalysisResultListItem[];
          loadingCursor?: never;
        }
      | {
          status: "running";
          results: AnalysisResultListItem[];
          loadingCursor: AnalysisResultListCursorToken;
        }
    ))
  | (JobRequestScope & {
      status: "success";
      results: AnalysisResultListItem[];
      nextCursor: AnalysisResultListCursorToken | null;
    })
  | AnalysisResultFailure;

export type AnalysisResultReadState =
  | { status: "idle" }
  | (JobRequestScope & {
      status: "running";
      analysisResultRef: AnalysisResultRef;
    })
  | (JobRequestScope & {
      status: "success";
      response: JobAnalysisResultReadSuccess;
    })
  | (JobRequestScope & {
      status: "error";
      item: AnalysisResultListItem;
      message: string;
    });

export type AnalysisResultReadTarget = Readonly<{
  scope: JobRequestScope;
  item: AnalysisResultListItem;
}>;

export type AnalysisResultPageTarget = PageTarget<
  JobRequestScope,
  AnalysisResultListCursorToken
>;
export type AnalysisResultListReadTarget = ReadTarget<
  JobRequestScope,
  AnalysisResultListCursorToken
>;

export function analysisResultRequestScope(
  state: AnalysisResultListState
): JobRequestScope | undefined {
  return state.status === "idle"
    ? undefined
    : jobRequestScope(state, state.jobRef);
}

export function analysisResultPageTarget(
  state: AnalysisResultListState
): AnalysisResultPageTarget | undefined {
  if (state.status === "idle" || state.status === "running") return undefined;
  const scope = analysisResultRequestScope(state);
  if (scope === undefined) return undefined;
  const cursor = state.status === "success"
    ? state.nextCursor
    : state.retryCursor;
  return pageTarget(scope, cursor);
}

export function analysisResultReadTarget(
  state: AnalysisResultListState,
  item: AnalysisResultListItem
): AnalysisResultReadTarget | undefined {
  if (state.status === "idle") return undefined;
  const scope = analysisResultRequestScope(state);
  if (
    scope === undefined ||
    (state.status === "running" && state.loadingCursor === undefined)
  ) {
    return undefined;
  }
  const known = state.results.find((candidate) =>
    sameAnalysisResultItem(candidate, item)
  );
  return known === undefined ? undefined : { scope, item: known };
}

export function analysisResultReadRetryTarget(
  listState: AnalysisResultListState,
  readState: AnalysisResultReadState
): AnalysisResultReadTarget | undefined {
  if (readState.status !== "error") return undefined;
  const published = analysisResultReadTarget(listState, readState.item);
  const failedScope = jobRequestScope(readState, readState.jobRef);
  return published !== undefined &&
    sameJobRequestScope(published.scope, failedScope)
      ? published
      : undefined;
}

export function admitAnalysisResultRead(
  state: AnalysisResultListState,
  currentScope: JobRequestScope,
  readState: AnalysisResultReadState,
  candidate: AnalysisResultReadTarget
): AnalysisResultReadTarget | undefined {
  if (readState.status === "running") return undefined;
  const published = analysisResultReadTarget(state, candidate.item);
  return published !== undefined &&
    sameJobRequestScope(published.scope, currentScope) &&
    sameJobRequestScope(candidate.scope, published.scope)
      ? published
      : undefined;
}

export function sameAnalysisResultItem(
  left: AnalysisResultListItem,
  right: AnalysisResultListItem
): boolean {
  return (
    left.analysisResultRef === right.analysisResultRef &&
    left.providerRef === right.providerRef &&
    left.resultSchemaId === right.resultSchemaId &&
    left.resultFingerprint === right.resultFingerprint &&
    left.resultByteLength === right.resultByteLength &&
    left.createdAt === right.createdAt
  );
}
