import type {
  AnalysisResultListItem,
  JobAnalysisResultListResult
} from "../../api/job-analysis-result-list";
import type { AnalysisResultListCursorToken } from "../../api/list-cursor-token";
import {
  advanceCursorHistory,
  pageTarget,
  type PageTarget,
  type ReadTarget
} from "./page-target";
import {
  jobRequestScope,
  sameJobRequestScope,
  type JobRequestScope
} from "./job-request-scope";
import type { ReadUpdate } from "./read-update";
import type { RefreshRecency } from "./refresh-recency";

type AnalysisResultFailure = JobRequestScope & {
  status: "error";
  cause: "request-failure" | "malformed-response" | "aggregation-conflict";
  message: string;
  results: readonly AnalysisResultListItem[];
  cursorHistory: readonly AnalysisResultListCursorToken[];
  retryCursor?: AnalysisResultListCursorToken;
};

export type AnalysisResultListState =
  | { status: "idle" }
  | (RefreshRecency & (
      | (JobRequestScope & (
          | {
              status: "running";
              results: readonly AnalysisResultListItem[];
              cursorHistory: readonly AnalysisResultListCursorToken[];
              loadingCursor?: never;
            }
          | {
              status: "running";
              results: readonly AnalysisResultListItem[];
              cursorHistory: readonly AnalysisResultListCursorToken[];
              loadingCursor: AnalysisResultListCursorToken;
            }
        ))
      | (JobRequestScope & {
          status: "success";
          results: readonly AnalysisResultListItem[];
          cursorHistory: readonly AnalysisResultListCursorToken[];
          nextCursor: AnalysisResultListCursorToken | null;
        })
      | AnalysisResultFailure
    ));

/** The workspace owns Result metadata; byte loading belongs to the standalone viewer. */
export type AnalysisResultState = Readonly<{
  list: AnalysisResultListState;
}>;

export type AnalysisResultPageTarget = PageTarget<
  JobRequestScope,
  AnalysisResultListCursorToken
>;
export type AnalysisResultListReadTarget = ReadTarget<
  JobRequestScope,
  AnalysisResultListCursorToken
>;
type AnalysisResultListTransitionResult =
  | Extract<JobAnalysisResultListResult, { status: "success" }>
  | Readonly<{ status: "error"; message: string }>;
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
  const cursor = state.status === "success"
    ? state.nextCursor
    : state.retryCursor;
  return pageTarget(
    analysisResultRequestScope(state),
    cursor,
    state.cursorHistory
  );
}

export function sameAnalysisResultItem(
  left: AnalysisResultListItem,
  right: AnalysisResultListItem
): boolean {
  return (
    left.analysisResultRef === right.analysisResultRef &&
    left.executionAttemptRef === right.executionAttemptRef &&
    left.providerRef === right.providerRef &&
    left.resultSchemaId === right.resultSchemaId &&
    left.resultFingerprint === right.resultFingerprint &&
    left.resultByteLength === right.resultByteLength &&
    left.createdAt === right.createdAt
  );
}

export function analysisResultItemsForScope(
  state: AnalysisResultListState,
  scope: JobRequestScope
): readonly AnalysisResultListItem[] {
  return state.status !== "idle" && sameJobRequestScope(state, scope)
    ? state.results
    : [];
}

export function runningAnalysisResultList(
  scope: JobRequestScope,
  results: readonly AnalysisResultListItem[],
  cursorHistory: readonly AnalysisResultListCursorToken[],
  cursor?: AnalysisResultListCursorToken
): AnalysisResultListState {
  return {
    status: "running",
    ...scope,
    results,
    cursorHistory,
    ...(cursor === undefined ? {} : { loadingCursor: cursor })
  };
}

export function analysisResultListUpdateFromResult(
  result: AnalysisResultListTransitionResult,
  scope: JobRequestScope,
  previousResults: readonly AnalysisResultListItem[],
  cursorHistory: readonly AnalysisResultListCursorToken[],
  cursor?: AnalysisResultListCursorToken
): ReadUpdate<AnalysisResultListState> {
  if (result.status === "success") {
    if (result.response.jobRef !== scope.jobRef) {
      const rejection = {
        cause: "malformed-response" as const,
        responseStatus: result.httpStatus,
        message: "AnalysisResult-list response Job did not match the request."
      };
      return {
        state: {
          status: "error",
          cause: "malformed-response",
          ...scope,
          results: previousResults,
          cursorHistory,
          ...(cursor === undefined ? {} : { retryCursor: cursor }),
          message: rejection.message
        },
        rejection
      };
    }
    const results = reconcileAnalysisResultItems(
      previousResults,
      result.response.results,
      cursor !== undefined
    );
    if (results === undefined) {
      const rejection = {
        cause: "aggregation-conflict" as const,
        responseStatus: result.httpStatus,
        message:
          "The API returned different metadata for an AnalysisResult already shown. Refresh the Job before opening results again."
      };
      return {
        state: {
          status: "error",
          cause: "aggregation-conflict",
          ...scope,
          results: previousResults,
          cursorHistory,
          ...(cursor === undefined ? {} : { retryCursor: cursor }),
          message: rejection.message
        },
        rejection
      };
    }
    const advancedHistory = advanceCursorHistory(
      cursorHistory,
      cursor,
      result.response.nextCursor
    );
    if (advancedHistory === undefined) {
      const rejection = {
        cause: "malformed-response" as const,
        responseStatus: result.httpStatus,
        message: "AnalysisResult-list response repeated an already consumed cursor."
      };
      return {
        state: {
          status: "error",
          cause: "malformed-response",
          ...scope,
          results: previousResults,
          cursorHistory,
          ...(cursor === undefined ? {} : { retryCursor: cursor }),
          message: rejection.message
        },
        rejection
      };
    }
    return {
      state: {
        status: "success",
        ...scope,
        results,
        cursorHistory: advancedHistory,
        nextCursor: result.response.nextCursor
      },
      rejection: null
    };
  }
  return {
    state: {
      status: "error",
      cause: "request-failure",
      ...scope,
      results: previousResults,
      cursorHistory,
      ...(cursor === undefined ? {} : { retryCursor: cursor }),
      message: result.message
    },
    rejection: null
  };
}

function reconcileAnalysisResultItems(
  previous: readonly AnalysisResultListItem[],
  incoming: readonly AnalysisResultListItem[],
  appendPage: boolean
): readonly AnalysisResultListItem[] | undefined {
  const knownByRef = new Map(
    previous.map((item) => [item.analysisResultRef, item])
  );
  const reconciled = appendPage ? [...previous] : [];
  const seen = new Set(reconciled.map((item) => item.analysisResultRef));
  for (const item of incoming) {
    const prior = knownByRef.get(item.analysisResultRef);
    if (prior !== undefined && !sameAnalysisResultItem(prior, item)) {
      return undefined;
    }
    knownByRef.set(item.analysisResultRef, item);
    if (!seen.has(item.analysisResultRef)) {
      reconciled.push(item);
      seen.add(item.analysisResultRef);
    }
  }
  return Object.freeze(reconciled);
}
