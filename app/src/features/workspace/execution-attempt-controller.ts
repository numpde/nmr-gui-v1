import type {
  JobExecutionAttemptListResult
} from "../../api/job-execution-attempt-list";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  executionAttemptListUpdateFromResult,
  executionAttemptPageTarget,
  executionAttemptRequestScope,
  executionAttemptsForScope,
  runningExecutionAttemptList,
  type ExecutionAttemptListReadTarget,
  type ExecutionAttemptListState
} from "./execution-attempt-list-state";
import { admitReadTarget } from "./page-target";
import type { ReadUpdate } from "./read-update";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "./job-request-scope";
import {
  carryRefreshRecency,
  currentRefreshTimestamp,
  settleRefreshRecency,
  type RefreshClock
} from "./refresh-recency";

export type ExecutionAttemptReadAttempt = Readonly<{
  kind: ExecutionAttemptListReadTarget["kind"];
  running: Extract<ExecutionAttemptListState, { status: "running" }>;
}>;

type PublicStateController = Pick<
  PublishedStateController<ExecutionAttemptListState>,
  "read" | "subscribe"
>;

export type ExecutionAttemptController = PublicStateController & Readonly<{
  beginRead: (
    scope: JobRequestScope,
    target: ExecutionAttemptListReadTarget
  ) => ExecutionAttemptReadAttempt | undefined;
  ownsRead: (attempt: ExecutionAttemptReadAttempt) => boolean;
  completeRead: (
    attempt: ExecutionAttemptReadAttempt,
    result:
      | Extract<JobExecutionAttemptListResult, { status: "success" }>
      | Readonly<{
          status: "error";
          cause:
            | "request-failure"
            | "malformed-response"
            | "response-processing-failure";
          message: string;
        }>
  ) => ReadUpdate<ExecutionAttemptListState> | undefined;
  reset: () => ExecutionAttemptListState;
}>;

const initialState: ExecutionAttemptListState = { status: "idle" };

function scopeFromRunningExecutionAttempts(
  running: Extract<ExecutionAttemptListState, { status: "running" }>
): JobRequestScope {
  const scope = executionAttemptRequestScope(running);
  if (scope === undefined) {
    throw new Error(
      "ExecutionAttemptController running list has no request scope."
    );
  }
  return scope;
}

export function createExecutionAttemptController(
  initial: ExecutionAttemptListState = initialState,
  now: RefreshClock = currentRefreshTimestamp
): ExecutionAttemptController {
  const state = createPublishedStateController(initial);

  const revise = <Result>(
    operation: (current: ExecutionAttemptListState) => Readonly<{
      state: ExecutionAttemptListState;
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

  const beginRead = (
    scope: JobRequestScope,
    target: ExecutionAttemptListReadTarget
  ): ExecutionAttemptReadAttempt | undefined => {
    const started = revise<ExecutionAttemptReadAttempt>((current) => {
    const admitted = admitReadTarget(
      executionAttemptPageTarget(current),
      scope,
      target,
      current.status === "running",
      sameJobRequestScope
    );
    if (admitted === undefined) return { state: current };
    const cursor = admitted.kind === "continuation"
      ? admitted.cursor
      : undefined;
    const cursorHistory = admitted.kind === "continuation"
      ? admitted.consumedCursors
      : [];
    const previousAttempts = executionAttemptsForScope(current, scope);
    const previousScope = executionAttemptRequestScope(current);
    const running = carryRefreshRecency(
      runningExecutionAttemptList(
        scope,
        previousAttempts,
        cursorHistory,
        cursor
      ),
      current,
      previousScope !== undefined && sameJobRequestScope(previousScope, scope)
    ) as Extract<ExecutionAttemptListState, { status: "running" }>;
    const attempt = Object.freeze({ kind: admitted.kind, running });
    return {
      state: running,
      result: attempt
    };
    });
    return started;
  };

  const ownsRead = (attempt: ExecutionAttemptReadAttempt) =>
    state.read() === attempt.running;

  const completeRead = (
    attempt: ExecutionAttemptReadAttempt,
    result:
      | Extract<JobExecutionAttemptListResult, { status: "success" }>
      | Readonly<{
          status: "error";
          cause:
            | "request-failure"
            | "malformed-response"
            | "response-processing-failure";
          message: string;
        }>
  ) => revise<ReadUpdate<ExecutionAttemptListState>>((current) => {
    if (current !== attempt.running) {
      return { state: current };
    }
    const running = attempt.running;
    const update = executionAttemptListUpdateFromResult(
      result,
      scopeFromRunningExecutionAttempts(running),
      running.attempts,
      running.cursorHistory,
      running.loadingCursor
    );
    const list = settleRefreshRecency(
      update.state,
      running,
      update.state.status === "success" && attempt.kind === "refresh",
      now
    );
    const settled = Object.freeze({ ...update, state: list });
    return { state: list, result: settled };
  });

  const reset = () => {
    state.revise(() => initialState);
    return initialState;
  };

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    beginRead,
    ownsRead,
    completeRead,
    reset
  });
}
