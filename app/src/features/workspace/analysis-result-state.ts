import type {
  AnalysisResultListItem,
  JobAnalysisResultListResult
} from "../../api/job-analysis-result-list";
import type {
  JobAnalysisResultReadResult,
  JobAnalysisResultReadSuccess
} from "../../api/job-analysis-result-read";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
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

export type AnalysisResultState = Readonly<{
  list: AnalysisResultListState;
  read: AnalysisResultReadState;
}>;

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
type AnalysisResultListTransitionResult =
  | Extract<JobAnalysisResultListResult, { status: "success" }>
  | Readonly<{ status: "error"; message: string }>;
type AnalysisResultReadTransitionResult =
  | Extract<JobAnalysisResultReadResult, { status: "success" }>
  | Readonly<{ status: "error"; message: string }>;

export function analysisResultRequestScope(
  state: AnalysisResultListState
): JobRequestScope | undefined {
  return state.status === "idle"
    ? undefined
    : jobRequestScope(state, state.jobRef);
}

export function analysisResultReadRequestScope(
  state: AnalysisResultReadState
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
  return pageTarget(scope, cursor, state.cursorHistory);
}

export function analysisResultReadTarget(
  state: AnalysisResultListState,
  item: AnalysisResultListItem
): AnalysisResultReadTarget | undefined {
  if (
    state.status === "idle" ||
    (state.status === "error" && state.cause !== "request-failure")
  ) return undefined;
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

export function runningAnalysisResultRead(
  scope: JobRequestScope,
  item: AnalysisResultListItem
): AnalysisResultReadState {
  return {
    status: "running",
    ...scope,
    analysisResultRef: item.analysisResultRef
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

export function analysisResultReadStateFromResult(
  result: AnalysisResultReadTransitionResult,
  scope: JobRequestScope,
  item: AnalysisResultListItem
): ReadUpdate<AnalysisResultReadState> {
  if (result.status !== "success") {
    return {
      state: { status: "error", ...scope, item, message: result.message },
      rejection: null
    };
  }
  if (!analysisResultReadMatches(result.response, scope, item)) {
    const rejection = {
      cause: "malformed-response" as const,
      responseStatus: result.httpStatus,
      message: "AnalysisResult response did not match the selected result."
    };
    return {
      state: {
        status: "error",
        ...scope,
        item,
        message: rejection.message
      },
      rejection
    };
  }
  return {
    state: { status: "success", ...scope, response: result.response },
    rejection: null
  };
}

function analysisResultReadMatches(
  response: JobAnalysisResultReadSuccess,
  scope: JobRequestScope,
  item: AnalysisResultListItem
): boolean {
  return response.jobRef === scope.jobRef &&
    response.analysisResultRef === item.analysisResultRef &&
    response.executionAttemptRef === item.executionAttemptRef &&
    response.resultSchemaId === item.resultSchemaId &&
    response.resultFingerprint === item.resultFingerprint &&
    response.resultByteLength === item.resultByteLength &&
    response.createdAt === item.createdAt;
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
