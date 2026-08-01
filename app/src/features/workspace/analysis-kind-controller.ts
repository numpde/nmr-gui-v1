import type {
  AnalysisKindListItem,
  AnalysisKindListResult
} from "../../api/analysis-kind-list";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { AnalysisKindListCursorToken } from "../../api/list-cursor-token";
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
  runningAnalysisKindDiscovery,
  type AnalysisKindDiscoveryState,
  type AnalysisKindReadTarget,
  type AnalysisKindSelectionTarget
} from "./analysis-kind-discovery-state";
import { admitReadTarget } from "./page-target";
import type { ReadRejection } from "./read-update";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";

export type AnalysisKindReadAttempt = Readonly<{
  running: Extract<AnalysisKindDiscoveryState, { status: "running" }>;
  scope: ProjectRequestScope;
  previousKinds: readonly AnalysisKindListItem[];
  cursorHistory: readonly AnalysisKindListCursorToken[];
  loadingCursor?: AnalysisKindListCursorToken;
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
  reset: () => AnalysisKindDiscoveryState;
}>;

const initialState: AnalysisKindDiscoveryState = { status: "idle" };

export function createAnalysisKindController(
  initial: AnalysisKindDiscoveryState = initialState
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
      const running = runningAnalysisKindDiscovery(
        scope,
        previousKinds,
        cursorHistory,
        cursor
      ) as Extract<AnalysisKindDiscoveryState, { status: "running" }>;
      const attempt = Object.freeze({
        running,
        scope,
        previousKinds,
        cursorHistory,
        ...(cursor === undefined ? {} : { loadingCursor: cursor }),
        allowSoleAutomaticSelection: current.status === "idle"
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
    return activeAttempt === attempt &&
      current === attempt.running &&
      currentScope !== undefined &&
      sameProjectRequestScope(currentScope, attempt.scope);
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
        context.currentScope === undefined ||
        !sameProjectRequestScope(context.currentScope, attempt.scope)
      ) return current;
      const update = analysisKindDiscoveryUpdateFromResult(
        result,
        attempt.scope,
        attempt.previousKinds,
        attempt.cursorHistory,
        attempt.loadingCursor
      );
      let selectionRecommendation:
        AnalysisKindSelectionRecommendation | null = null;
      if (
        context.allowSelectionChange &&
        update.state.status === "success" &&
        update.state.nextCursor === null
      ) {
        const selected = context.selectedAnalysisKindRef;
        const selectedIsMissing = selected !== null &&
          !update.state.analysisKinds.some((kind) =>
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
          update.state.analysisKinds.length === 1
        ) {
          selectionRecommendation = {
            previous: null,
            next: update.state.analysisKinds[0]!.analysisKindRef,
            reason: "sole-complete-directory"
          };
        }
      }
      settled = Object.freeze({
          rejection: update.rejection,
          selectionRecommendation
        });
      return update.state;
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
    reset
  });
}
