import type {
  AnalysisResultListItem,
  JobAnalysisResultListResult
} from "../../api/job-analysis-result-list";
import type {
  JobAnalysisResultReadResult
} from "../../api/job-analysis-result-read";
import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  admitAnalysisResultRead,
  analysisResultItemsForScope,
  analysisResultListUpdateFromResult,
  analysisResultPageTarget,
  analysisResultRequestScope,
  analysisResultReadRequestScope,
  analysisResultReadTarget,
  analysisResultReadStateFromResult,
  runningAnalysisResultList,
  runningAnalysisResultRead,
  type AnalysisResultState,
  type AnalysisResultListReadTarget,
  type AnalysisResultListState,
  type AnalysisResultReadState,
  type AnalysisResultReadTarget
} from "./analysis-result-state";

export type { AnalysisResultState } from "./analysis-result-state";
import { admitReadTarget } from "./page-target";
import type { ReadRejection } from "./read-update";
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

export type AnalysisResultListAttempt = Readonly<{
  kind: AnalysisResultListReadTarget["kind"];
  running: Extract<AnalysisResultListState, { status: "running" }>;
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
  item: AnalysisResultListItem;
}>;

export type AnalysisResultReadSettlement = Readonly<{
  rejection: ReadRejection | null;
}>;

type PublicStateController = Pick<
  PublishedStateController<AnalysisResultState>,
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
  beginResultReadRef: (
    currentScope: JobRequestScope,
    analysisResultRef: AnalysisResultRef
  ) => AnalysisResultReadAttempt | undefined;
  ownsResultRead: (attempt: AnalysisResultReadAttempt) => boolean;
  completeResultRead: (
    attempt: AnalysisResultReadAttempt,
    result:
      | Extract<JobAnalysisResultReadResult, { status: "success" }>
      | Readonly<{ status: "error"; message: string }>
  ) => AnalysisResultReadSettlement | undefined;
  reset: () => AnalysisResultState;
}>;

const initialState: AnalysisResultState = {
  list: { status: "idle" },
  read: { status: "idle" }
};

function scopeFromRunningAnalysisResults(
  running: Extract<AnalysisResultListState, { status: "running" }>
): JobRequestScope {
  const scope = analysisResultRequestScope(running);
  if (scope === undefined) {
    throw new Error("AnalysisResultController running list has no request scope.");
  }
  return scope;
}

function scopeFromRunningAnalysisResult(
  running: Extract<AnalysisResultReadState, { status: "running" }>
): JobRequestScope {
  const scope = analysisResultReadRequestScope(running);
  if (scope === undefined) {
    throw new Error("AnalysisResultController running result has no request scope.");
  }
  return scope;
}

export function createAnalysisResultController(
  initial: AnalysisResultState = initialState,
  now: RefreshClock = currentRefreshTimestamp
): AnalysisResultController {
  const state = createPublishedStateController(initial);
  let activeResultAttempt: AnalysisResultReadAttempt | undefined;

  const revise = <Result>(
    operation: (current: AnalysisResultState) => Readonly<{
      state: AnalysisResultState;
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
    const previousScope = analysisResultRequestScope(current.list);
    const running = carryRefreshRecency(
      runningAnalysisResultList(
        scope,
        previousResults,
        cursorHistory,
        cursor
      ),
      current.list,
      previousScope !== undefined && sameJobRequestScope(previousScope, scope)
    ) as Extract<AnalysisResultListState, { status: "running" }>;
    const resultReadInvalidated =
      cursor === undefined && current.read.status !== "idle";
    const attempt = Object.freeze({ kind: admitted.kind, running });
    if (resultReadInvalidated) activeResultAttempt = undefined;
    return {
      state: Object.freeze({
        list: running,
        read: resultReadInvalidated ? { status: "idle" as const } : current.read
      }),
      result: Object.freeze({ attempt, resultReadInvalidated })
    };
    });
    if (started === undefined) return undefined;
    return started;
  };

  const ownsListRead = (attempt: AnalysisResultListAttempt) =>
    state.read().list === attempt.running;

  const completeListRead = (
    attempt: AnalysisResultListAttempt,
    result:
      | Extract<JobAnalysisResultListResult, { status: "success" }>
      | Readonly<{ status: "error"; message: string }>
  ) => revise<AnalysisResultListSettlement>((current) => {
    if (current.list !== attempt.running) return { state: current };
    const running = attempt.running;
    const update = analysisResultListUpdateFromResult(
      result,
      scopeFromRunningAnalysisResults(running),
      running.results,
      running.cursorHistory,
      running.loadingCursor
    );
    const list = settleRefreshRecency(
      update.state,
      running,
      update.state.status === "success" && attempt.kind === "refresh",
      now
    );
    const shouldInvalidateRead =
      current.read.status !== "idle" &&
      (running.loadingCursor === undefined ||
        update.rejection?.cause === "aggregation-conflict");
    if (shouldInvalidateRead) activeResultAttempt = undefined;
    const next = {
      state: Object.freeze({
        list,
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
      item: admitted.item,
      running
    });
    return {
      state: Object.freeze({ ...current, read: running }),
      result: attempt
    };
    });
    if (started !== undefined) activeResultAttempt = started;
    return started;
  };

  const beginResultReadRef = (
    currentScope: JobRequestScope,
    analysisResultRef: AnalysisResultRef
  ): AnalysisResultReadAttempt | undefined => {
    const started = revise<AnalysisResultReadAttempt>((current) => {
      if (current.read.status === "running") return { state: current };
      const listScope = analysisResultRequestScope(current.list);
      if (
        listScope === undefined ||
        !sameJobRequestScope(listScope, currentScope)
      ) return { state: current };
      const item = current.list.status === "idle"
        ? undefined
        : current.list.results.find((candidate) =>
            candidate.analysisResultRef === analysisResultRef
          );
      if (item === undefined) return { state: current };
      const candidate = analysisResultReadTarget(current.list, item);
      if (
        candidate === undefined ||
        !sameJobRequestScope(candidate.scope, currentScope)
      ) return { state: current };
      const running = runningAnalysisResultRead(currentScope, item) as Extract<
        AnalysisResultReadState,
        { status: "running" }
      >;
      const attempt = Object.freeze({ item, running });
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
      scopeFromRunningAnalysisResult(attempt.running),
      attempt.item
    );
    activeResultAttempt = undefined;
    const next = {
      state: Object.freeze({ ...current, read: update.state }),
      result: Object.freeze({ rejection: update.rejection })
    };
    return next;
  });

  const reset = () => {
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
    beginResultReadRef,
    ownsResultRead,
    completeResultRead,
    reset
  });
}
