/** Owns retained, selected-Job-scoped pagination for explicit Attempt reads. */
import type {
  ExecutionAttemptListItem,
  JobExecutionAttemptListResult
} from "../../api/job-execution-attempt-list";
import type { ExecutionAttemptListCursorToken } from "../../api/list-cursor-token";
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

type ExecutionAttemptListFailure = JobRequestScope & {
  status: "error";
  cause:
    | "request-failure"
    | "malformed-response"
    | "response-processing-failure"
    | "aggregation-conflict";
  message: string;
  attempts: readonly ExecutionAttemptListItem[];
  cursorHistory: readonly ExecutionAttemptListCursorToken[];
  retryCursor?: ExecutionAttemptListCursorToken;
};

export type ExecutionAttemptListState =
  | { status: "idle" }
  | (RefreshRecency & (
      | (JobRequestScope & {
          status: "running";
          attempts: readonly ExecutionAttemptListItem[];
          cursorHistory: readonly ExecutionAttemptListCursorToken[];
          loadingCursor?: ExecutionAttemptListCursorToken;
        })
      | (JobRequestScope & {
          status: "success";
          attempts: readonly ExecutionAttemptListItem[];
          cursorHistory: readonly ExecutionAttemptListCursorToken[];
          nextCursor: ExecutionAttemptListCursorToken | null;
        })
      | ExecutionAttemptListFailure
    ));

export type ExecutionAttemptPageTarget = PageTarget<
  JobRequestScope,
  ExecutionAttemptListCursorToken
>;
export type ExecutionAttemptListReadTarget = ReadTarget<
  JobRequestScope,
  ExecutionAttemptListCursorToken
>;
type ExecutionAttemptListTransitionResult =
  | Extract<JobExecutionAttemptListResult, { status: "success" }>
  | Readonly<{
      status: "error";
      cause:
        | "request-failure"
        | "malformed-response"
        | "response-processing-failure";
      message: string;
    }>;

export function executionAttemptRequestScope(
  state: ExecutionAttemptListState
): JobRequestScope | undefined {
  return state.status === "idle"
    ? undefined
    : jobRequestScope(state, state.jobRef);
}

export function executionAttemptPageTarget(
  state: ExecutionAttemptListState
): ExecutionAttemptPageTarget | undefined {
  if (state.status === "idle" || state.status === "running") return undefined;
  const scope = executionAttemptRequestScope(state);
  if (scope === undefined) return undefined;
  if (state.status === "error" && state.cause !== "request-failure") {
    return undefined;
  }
  const cursor = state.status === "success"
    ? state.nextCursor
    : state.retryCursor;
  return pageTarget(scope, cursor, state.cursorHistory);
}

export function executionAttemptsForScope(
  state: ExecutionAttemptListState,
  scope: JobRequestScope
): readonly ExecutionAttemptListItem[] {
  return state.status !== "idle" && sameJobRequestScope(state, scope)
    ? state.attempts
    : [];
}

export function runningExecutionAttemptList(
  scope: JobRequestScope,
  attempts: readonly ExecutionAttemptListItem[],
  cursorHistory: readonly ExecutionAttemptListCursorToken[],
  cursor?: ExecutionAttemptListCursorToken
): ExecutionAttemptListState {
  return {
    status: "running",
    ...scope,
    attempts,
    cursorHistory,
    ...(cursor === undefined ? {} : { loadingCursor: cursor })
  };
}

export function executionAttemptListUpdateFromResult(
  result: ExecutionAttemptListTransitionResult,
  scope: JobRequestScope,
  previousAttempts: readonly ExecutionAttemptListItem[],
  cursorHistory: readonly ExecutionAttemptListCursorToken[],
  cursor?: ExecutionAttemptListCursorToken
): ReadUpdate<ExecutionAttemptListState> {
  if (result.status !== "success") {
    const { cause } = result;
    return {
      state: {
        status: "error",
        cause,
        ...scope,
        attempts: previousAttempts,
        cursorHistory,
        ...(cause === "request-failure" && cursor !== undefined
          ? { retryCursor: cursor }
          : {}),
        message: result.message
      },
      rejection: null
    };
  }

  const attempts = reconcileExecutionAttempts(
    previousAttempts,
    result.response.attempts,
    cursor !== undefined
  );
  if (attempts === undefined) {
    const rejection = {
      cause: "aggregation-conflict" as const,
      responseStatus: result.httpStatus,
      message:
        "The API repeated an execution attempt from an earlier page. Read the execution attempts again."
    };
    return {
      state: {
        status: "error",
        cause: rejection.cause,
        ...scope,
        attempts: previousAttempts,
        cursorHistory,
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
      message: "Execution-attempt-list response repeated an already consumed cursor."
    };
    return {
      state: {
        status: "error",
        cause: rejection.cause,
        ...scope,
        attempts: previousAttempts,
        cursorHistory,
        message: rejection.message
      },
      rejection
    };
  }

  return {
    state: {
      status: "success",
      ...scope,
      attempts,
      cursorHistory: advancedHistory,
      nextCursor: result.response.nextCursor
    },
    rejection: null
  };
}

/** Refresh replaces mutable observations; a keyset continuation only appends. */
function reconcileExecutionAttempts(
  previous: readonly ExecutionAttemptListItem[],
  incoming: readonly ExecutionAttemptListItem[],
  appendPage: boolean
): readonly ExecutionAttemptListItem[] | undefined {
  if (!appendPage) return Object.freeze([...incoming]);
  const reconciled = [...previous];
  const seen = new Set(reconciled.map((item) => item.executionAttemptRef));
  for (const item of incoming) {
    if (seen.has(item.executionAttemptRef)) return undefined;
    seen.add(item.executionAttemptRef);
    reconciled.push(item);
  }
  return Object.freeze(reconciled);
}
