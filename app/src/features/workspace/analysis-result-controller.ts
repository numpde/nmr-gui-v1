import type {
  AnalysisResultListItem,
  JobAnalysisResultListResult
} from "../../api/job-analysis-result-list";
import type {
  JobAnalysisResultReadResult
} from "../../api/job-analysis-result-read";
import type { AnalysisResultListCursorToken } from "../../api/list-cursor-token";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  admitAnalysisResultRead,
  analysisResultItemsForScope,
  analysisResultListUpdateFromResult,
  analysisResultPageTarget,
  analysisResultReadStateFromResult,
  runningAnalysisResultList,
  runningAnalysisResultRead,
  type AnalysisResultListReadTarget,
  type AnalysisResultListState,
  type AnalysisResultReadState,
  type AnalysisResultReadTarget
} from "./analysis-result-state";
import { admitReadTarget } from "./page-target";
import type { ReadRejection } from "./read-update";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "./job-request-scope";

export type AnalysisResultControllerState = Readonly<{
  list: AnalysisResultListState;
  read: AnalysisResultReadState;
}>;

export type AnalysisResultListAttempt = Readonly<{
  running: Extract<AnalysisResultListState, { status: "running" }>;
  scope: JobRequestScope;
  previousResults: readonly AnalysisResultListItem[];
  cursorHistory: readonly AnalysisResultListCursorToken[];
  loadingCursor?: AnalysisResultListCursorToken;
}>;

export type AnalysisResultListStart = Readonly<{
  attempt: AnalysisResultListAttempt;
  resultReadInvalidated: boolean;
}>;

export type AnalysisResultListSettlement = Readonly<{
  rejection: ReadRejection | null;
  resultReadInvalidated: boolean;
}>;

export type AnalysisResultReadAttempt = Readonly<{
  running: Extract<AnalysisResultReadState, { status: "running" }>;
  scope: JobRequestScope;
  item: AnalysisResultListItem;
}>;

export type AnalysisResultReadSettlement = Readonly<{
  rejection: ReadRejection | null;
}>;

type PublicStateController = Pick<
  PublishedStateController<AnalysisResultControllerState>,
  "read" | "subscribe"
>;

export type AnalysisResultController = PublicStateController & Readonly<{
  beginListRead: (
    scope: JobRequestScope,
    target: AnalysisResultListReadTarget
  ) => AnalysisResultListStart | undefined;
  ownsListRead: (attempt: AnalysisResultListAttempt) => boolean;
  completeListRead: (
    attempt: AnalysisResultListAttempt,
    result:
      | Extract<JobAnalysisResultListResult, { status: "success" }>
      | Readonly<{ status: "error"; message: string }>
  ) => AnalysisResultListSettlement | undefined;
  beginResultRead: (
    currentScope: JobRequestScope,
    candidate: AnalysisResultReadTarget
  ) => AnalysisResultReadAttempt | undefined;
  ownsResultRead: (attempt: AnalysisResultReadAttempt) => boolean;
  completeResultRead: (
    attempt: AnalysisResultReadAttempt,
    result:
      | Extract<JobAnalysisResultReadResult, { status: "success" }>
      | Readonly<{ status: "error"; message: string }>
  ) => AnalysisResultReadSettlement | undefined;
  reset: () => AnalysisResultControllerState;
}>;

const initialState: AnalysisResultControllerState = {
  list: { status: "idle" },
  read: { status: "idle" }
};

export function createAnalysisResultController(
  initial: AnalysisResultControllerState = initialState
): AnalysisResultController {
  const state = createPublishedStateController(initial);
  let activeListAttempt: AnalysisResultListAttempt | undefined;
  let activeResultAttempt: AnalysisResultReadAttempt | undefined;

  const revise = <Result>(
    operation: (current: AnalysisResultControllerState) => Readonly<{
      state: AnalysisResultControllerState;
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

  const beginListRead = (
    scope: JobRequestScope,
    target: AnalysisResultListReadTarget
  ): AnalysisResultListStart | undefined => {
    const started = revise<AnalysisResultListStart>((current) => {
    const admitted = admitReadTarget(
      analysisResultPageTarget(current.list),
      scope,
      target,
      current.list.status === "running",
      sameJobRequestScope
    );
    if (admitted === undefined) return { state: current };
    const cursor = admitted.kind === "continuation"
      ? admitted.cursor
      : undefined;
    const cursorHistory = admitted.kind === "continuation"
      ? admitted.consumedCursors
      : [];
    const previousResults = analysisResultItemsForScope(current.list, scope);
    const running = runningAnalysisResultList(
      scope,
      previousResults,
      cursorHistory,
      cursor
    ) as Extract<AnalysisResultListState, { status: "running" }>;
    const resultReadInvalidated =
      cursor === undefined && current.read.status !== "idle";
    const attempt = Object.freeze({
      running,
      scope,
      previousResults,
      cursorHistory,
      ...(cursor === undefined ? {} : { loadingCursor: cursor })
    });
    return {
      state: Object.freeze({
        list: running,
        read: resultReadInvalidated ? { status: "idle" as const } : current.read
      }),
      result: Object.freeze({ attempt, resultReadInvalidated })
    };
    });
    if (started === undefined) return undefined;
    activeListAttempt = started.attempt;
    if (started.resultReadInvalidated) activeResultAttempt = undefined;
    return started;
  };

  const ownsListRead = (attempt: AnalysisResultListAttempt) =>
    activeListAttempt === attempt && state.read().list === attempt.running;

  const completeListRead = (
    attempt: AnalysisResultListAttempt,
    result:
      | Extract<JobAnalysisResultListResult, { status: "success" }>
      | Readonly<{ status: "error"; message: string }>
  ) => revise<AnalysisResultListSettlement>((current) => {
    if (
      activeListAttempt !== attempt ||
      current.list !== attempt.running
    ) return { state: current };
    const update = analysisResultListUpdateFromResult(
      result,
      attempt.scope,
      attempt.previousResults,
      attempt.cursorHistory,
      attempt.loadingCursor
    );
    const shouldInvalidateRead =
      current.read.status !== "idle" &&
      (attempt.loadingCursor === undefined ||
        update.rejection?.cause === "aggregation-conflict");
    const next = {
      state: Object.freeze({
        list: update.state,
        read: shouldInvalidateRead ? { status: "idle" as const } : current.read
      }),
      result: Object.freeze({
        rejection: update.rejection,
        resultReadInvalidated: shouldInvalidateRead
      })
    };
    return next;
  });

  const beginResultRead = (
    currentScope: JobRequestScope,
    candidate: AnalysisResultReadTarget
  ): AnalysisResultReadAttempt | undefined => {
    const started = revise<AnalysisResultReadAttempt>((current) => {
    const admitted = admitAnalysisResultRead(
      current.list,
      currentScope,
      current.read,
      candidate
    );
    if (admitted === undefined) return { state: current };
    const running = runningAnalysisResultRead(
      admitted.scope,
      admitted.item
    ) as Extract<AnalysisResultReadState, { status: "running" }>;
    const attempt = Object.freeze({
      running,
      scope: admitted.scope,
      item: admitted.item
    });
    return {
      state: Object.freeze({ ...current, read: running }),
      result: attempt
    };
    });
    if (started !== undefined) activeResultAttempt = started;
    return started;
  };

  const ownsResultRead = (attempt: AnalysisResultReadAttempt) => {
    const current = state.read();
    return activeResultAttempt === attempt && current.read === attempt.running;
  };

  const completeResultRead = (
    attempt: AnalysisResultReadAttempt,
    result:
      | Extract<JobAnalysisResultReadResult, { status: "success" }>
      | Readonly<{ status: "error"; message: string }>
  ) => revise<AnalysisResultReadSettlement>((current) => {
    if (
      activeResultAttempt !== attempt ||
      current.read !== attempt.running
    ) return { state: current };
    const update = analysisResultReadStateFromResult(
      result,
      attempt.scope,
      attempt.item
    );
    const next = {
      state: Object.freeze({ ...current, read: update.state }),
      result: Object.freeze({ rejection: update.rejection })
    };
    return next;
  });

  const reset = () => {
    activeListAttempt = undefined;
    activeResultAttempt = undefined;
    const next = Object.freeze(initialState);
    state.revise(() => next);
    return next;
  };

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    beginListRead,
    ownsListRead,
    completeListRead,
    beginResultRead,
    ownsResultRead,
    completeResultRead,
    reset
  });
}
