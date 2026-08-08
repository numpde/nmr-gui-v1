import type { AnalysisKindListResult } from "../../api/analysis-kind-list";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import type { DiscoveryAttemptFailure } from "./discovery-failure";
import {
  admitAnalysisKindSelection,
  analysisKindDiscoveryUpdateFromResult,
  analysisKindItemsForScope,
  analysisKindPageTarget,
  analysisKindRequestScope,
  analysisKindSelectionTarget,
  runningAnalysisKindDiscovery,
  type AnalysisKindDiscoveryState,
  type AnalysisKindReadTarget,
  type AnalysisKindSelectionTarget
} from "./analysis-kind-discovery-state";
import { admitReadTarget } from "./page-target";
import type { ReadRejection } from "./read-update";
import {
  carryRefreshRecency,
  currentRefreshTimestamp,
  settleRefreshRecency,
  type RefreshClock
} from "./refresh-recency";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";

export type AnalysisKindReadAttempt = Readonly<{
  kind: AnalysisKindReadTarget["kind"];
  running: Extract<AnalysisKindDiscoveryState, { status: "running" }>;
  allowSoleAutomaticSelection: boolean;
}>;

export type AnalysisKindSelectionRecommendation = Readonly<{
  previous: AnalysisKindRef | null;
  next: AnalysisKindRef | null;
  reason:
    | "sole-complete-directory"
    | "missing-from-complete-directory";
}>;

export type AnalysisKindReadSettlement = Readonly<{
  rejection: ReadRejection | null;
  selectionRecommendation: AnalysisKindSelectionRecommendation | null;
}>;

type PublicStateController = Pick<
  PublishedStateController<AnalysisKindDiscoveryState>,
  "read" | "subscribe"
>;

export type AnalysisKindController = PublicStateController & Readonly<{
  beginRead: (
    scope: ProjectRequestScope,
    target: AnalysisKindReadTarget
  ) => AnalysisKindReadAttempt | undefined;
  ownsRead: (
    attempt: AnalysisKindReadAttempt,
    currentScope: ProjectRequestScope | undefined
  ) => boolean;
  completeRead: (
    attempt: AnalysisKindReadAttempt,
    result:
      | Extract<AnalysisKindListResult, { status: "success" }>
      | DiscoveryAttemptFailure,
    context: Readonly<{
      currentScope: ProjectRequestScope | undefined;
      selectedAnalysisKindRef: AnalysisKindRef | null;
      allowSelectionChange: boolean;
    }>
  ) => AnalysisKindReadSettlement | undefined;
  admitSelection: (
    currentScope: ProjectRequestScope,
    candidate: AnalysisKindSelectionTarget
  ) => AnalysisKindSelectionTarget | undefined;
  selectionTarget: (
    currentScope: ProjectRequestScope,
    analysisKindRef: AnalysisKindRef | null
  ) => AnalysisKindSelectionTarget | undefined;
  reset: () => AnalysisKindDiscoveryState;
}>;

const initialState: AnalysisKindDiscoveryState = { status: "idle" };

function scopeFromRunning(
  running: Extract<AnalysisKindDiscoveryState, { status: "running" }>
): ProjectRequestScope {
  const scope = analysisKindRequestScope(running);
  if (scope === undefined) {
    throw new Error("AnalysisKindController running state has no request scope.");
  }
  return scope;
}

export function createAnalysisKindController(
  initial: AnalysisKindDiscoveryState = initialState,
  now: RefreshClock = currentRefreshTimestamp
): AnalysisKindController {
  const state = createPublishedStateController(initial);
  let activeAttempt: AnalysisKindReadAttempt | undefined;

  const beginRead = (
    scope: ProjectRequestScope,
    target: AnalysisKindReadTarget
  ) => {
    let started: AnalysisKindReadAttempt | undefined;
    state.revise((current) => {
      const admitted = admitReadTarget(
        analysisKindPageTarget(current),
        scope,
        target,
        current.status === "running",
        sameProjectRequestScope
      );
      if (admitted === undefined) return current;
      const cursor = admitted.kind === "continuation"
        ? admitted.cursor
        : undefined;
      const cursorHistory = admitted.kind === "continuation"
        ? admitted.consumedCursors
        : [];
      const previousKinds = analysisKindItemsForScope(current, scope);
      const previousScope = analysisKindRequestScope(current);
      const running = carryRefreshRecency(
        runningAnalysisKindDiscovery(
          scope,
          previousKinds,
          cursorHistory,
          cursor
        ),
        current,
        previousScope !== undefined && sameProjectRequestScope(previousScope, scope)
      ) as Extract<AnalysisKindDiscoveryState, { status: "running" }>;
      const attempt = Object.freeze({
        allowSoleAutomaticSelection: current.status === "idle",
        kind: admitted.kind,
        running
      });
      started = attempt;
      return running;
    });
    if (started !== undefined) activeAttempt = started;
    return started;
  };

  const ownsRead = (
    attempt: AnalysisKindReadAttempt,
    currentScope: ProjectRequestScope | undefined
  ) => {
    const current = state.read();
    if (
      activeAttempt !== attempt ||
      current !== attempt.running ||
      currentScope === undefined
    ) return false;
    return sameProjectRequestScope(
      currentScope,
      scopeFromRunning(attempt.running)
    );
  };

  const completeRead = (
    attempt: AnalysisKindReadAttempt,
    result:
      | Extract<AnalysisKindListResult, { status: "success" }>
      | DiscoveryAttemptFailure,
    context: Readonly<{
      currentScope: ProjectRequestScope | undefined;
      selectedAnalysisKindRef: AnalysisKindRef | null;
      allowSelectionChange: boolean;
    }>
  ) => {
    let settled: AnalysisKindReadSettlement | undefined;
    state.revise((current) => {
      if (
        activeAttempt !== attempt ||
        current !== attempt.running ||
        context.currentScope === undefined
      ) return current;
      const attemptScope = scopeFromRunning(attempt.running);
      if (!sameProjectRequestScope(context.currentScope, attemptScope)) {
        return current;
      }
      const update = analysisKindDiscoveryUpdateFromResult(
        result,
        attemptScope,
        attempt.running.analysisKinds,
        attempt.running.cursorHistory,
        attempt.running.loadingCursor
      );
      const discovery = settleRefreshRecency(
        update.state,
        attempt.running,
        update.state.status === "success" && attempt.kind === "refresh",
        now
      );
      let selectionRecommendation:
        AnalysisKindSelectionRecommendation | null = null;
      if (
        context.allowSelectionChange &&
        discovery.status === "success" &&
        discovery.nextCursor === null
      ) {
        const selected = context.selectedAnalysisKindRef;
        const selectedIsMissing = selected !== null &&
          !discovery.analysisKinds.some((kind) =>
            kind.analysisKindRef === selected
          );
        if (selectedIsMissing) {
          selectionRecommendation = {
            previous: selected,
            next: null,
            reason: "missing-from-complete-directory"
          };
        } else if (
          selected === null &&
          attempt.allowSoleAutomaticSelection &&
          discovery.analysisKinds.length === 1
        ) {
          selectionRecommendation = {
            previous: null,
            next: discovery.analysisKinds[0]!.analysisKindRef,
            reason: "sole-complete-directory"
          };
        }
      }
      settled = Object.freeze({
          rejection: update.rejection,
          selectionRecommendation
        });
      return discovery;
    });
    if (settled !== undefined) activeAttempt = undefined;
    return settled;
  };

  const admitSelection = (
    currentScope: ProjectRequestScope,
    candidate: AnalysisKindSelectionTarget
  ) => {
    const current = state.read();
    return admitAnalysisKindSelection(current, currentScope, candidate);
  };

  const selectionTarget = (
    currentScope: ProjectRequestScope,
    analysisKindRef: AnalysisKindRef | null
  ) => {
    const candidate = analysisKindSelectionTarget(state.read(), analysisKindRef);
    return candidate !== undefined &&
      sameProjectRequestScope(candidate.scope, currentScope)
      ? candidate
      : undefined;
  };

  const reset = () => {
    const current = state.read();
    activeAttempt = undefined;
    if (current.status === "idle") return current;
    state.publish(initialState);
    return initialState;
  };

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    beginRead,
    ownsRead,
    completeRead,
    admitSelection,
    selectionTarget,
    reset
  });
}
