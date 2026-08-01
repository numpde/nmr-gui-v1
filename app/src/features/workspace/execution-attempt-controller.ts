import type {
  ExecutionAttemptListItem,
  JobExecutionAttemptListResult
} from "../../api/job-execution-attempt-list";
import type { ExecutionAttemptListCursorToken } from "../../api/list-cursor-token";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  executionAttemptListUpdateFromResult,
  executionAttemptPageTarget,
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

export type ExecutionAttemptReadAttempt = Readonly<{
  running: Extract<ExecutionAttemptListState, { status: "running" }>;
  scope: JobRequestScope;
  previousAttempts: readonly ExecutionAttemptListItem[];
  cursorHistory: readonly ExecutionAttemptListCursorToken[];
  loadingCursor?: ExecutionAttemptListCursorToken;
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

export function createExecutionAttemptController(
  initial: ExecutionAttemptListState = initialState
): ExecutionAttemptController {
  const state = createPublishedStateController(initial);
  let activeAttempt: ExecutionAttemptReadAttempt | undefined;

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
    const running = runningExecutionAttemptList(
      scope,
      previousAttempts,
      cursorHistory,
      cursor
    ) as Extract<ExecutionAttemptListState, { status: "running" }>;
    const attempt = Object.freeze({
      running,
      scope,
      previousAttempts,
      cursorHistory,
      ...(cursor === undefined ? {} : { loadingCursor: cursor })
    });
    return {
      state: running,
      result: attempt
    };
    });
    if (started !== undefined) activeAttempt = started;
    return started;
  };

  const ownsRead = (attempt: ExecutionAttemptReadAttempt) =>
    activeAttempt === attempt && state.read() === attempt.running;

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
    if (activeAttempt !== attempt || current !== attempt.running) {
      return { state: current };
    }
    const update = executionAttemptListUpdateFromResult(
      result,
      attempt.scope,
      attempt.previousAttempts,
      attempt.cursorHistory,
      attempt.loadingCursor
    );
    return { state: update.state, result: update };
  });

  const reset = () => {
    activeAttempt = undefined;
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
