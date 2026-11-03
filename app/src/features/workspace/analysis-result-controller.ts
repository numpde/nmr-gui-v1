import { reconcileResourceRecords, type ResourceRevalidation } from "./resource-revalidation";
import type { AnalysisResultListCursorToken } from "../../api/list-cursor-token";
import type {
  JobAnalysisResultListResult
} from "../../api/job-analysis-result-list";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  analysisResultItemsForScope,
  analysisResultListUpdateFromResult,
  analysisResultPageTarget,
  analysisResultRequestScope,
  runningAnalysisResultList,
  type AnalysisResultState,
  type AnalysisResultListReadTarget,
  type AnalysisResultListState
} from "./analysis-result-state";

export type { AnalysisResultState } from "./analysis-result-state";
import { admitReadTarget } from "./page-target";
import type { ReadRejection } from "./read-update";
import {
  jobRequestScope,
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
}>;

export type AnalysisResultListSettlement = Readonly<{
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
      | Readonly<{ status: "error"; message: string }>,
    revalidation?: ResourceRevalidation<AnalysisResultListCursorToken>
  ) => AnalysisResultListSettlement | undefined;
  reset: () => AnalysisResultState;
}>;

const initialState: AnalysisResultState = {
  list: { status: "idle" }
};

export function createAnalysisResultController(
  initial: AnalysisResultState = initialState,
  now: RefreshClock = currentRefreshTimestamp
): AnalysisResultController {
  const state = createPublishedStateController(initial);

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
        : current.list.status !== "idle" && sameJobRequestScope(current.list, scope)
          ? current.list.cursorHistory : [];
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
      const attempt = Object.freeze({ kind: admitted.kind, running });
      return {
        state: Object.freeze({
          list: running
        }),
        result: Object.freeze({ attempt })
      };
    });
    return started;
  };

  const ownsListRead = (attempt: AnalysisResultListAttempt) =>
    state.read().list === attempt.running;

  const completeListRead = (
    attempt: AnalysisResultListAttempt,
    result:
      | Extract<JobAnalysisResultListResult, { status: "success" }>
      | Readonly<{ status: "error"; message: string }>,
    revalidation: ResourceRevalidation<AnalysisResultListCursorToken> = {}
  ) => revise<AnalysisResultListSettlement>((current) => {
    if (current.list !== attempt.running) return { state: current };
    const running = attempt.running;
    let update = analysisResultListUpdateFromResult(
      result,
      jobRequestScope(running, running.jobRef),
      running.results,
      attempt.kind === "refresh" && result.status === "success"
        ? revalidation.cursorHistory ?? [] : running.cursorHistory,
      running.loadingCursor
    );
    if (revalidation.rejection !== undefined) {
      update = { ...update, rejection: revalidation.rejection,
        state: update.state.status === "error" ? { ...update.state, cause: "aggregation-conflict" } : update.state };
    }
    if (update.state.status === "success") {
      update = { ...update, state: { ...update.state,
        results: reconcileResourceRecords(running.results, update.state.results, item => item.analysisResultRef),
        cursorHistory: revalidation.cursorHistory ?? update.state.cursorHistory
      } };
    }
    const list = settleRefreshRecency(
      update.state,
      running,
      update.state.status === "success" && attempt.kind === "refresh",
      now
    );
    return {
      state: Object.freeze({ list }),
      result: Object.freeze({ rejection: update.rejection })
    };
  });

  const reset = () => {
    return state.revise(() => Object.freeze(initialState));
  };

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    beginListRead,
    ownsListRead,
    completeListRead,
    reset
  });
}
