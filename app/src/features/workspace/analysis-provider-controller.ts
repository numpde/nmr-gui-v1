import { reconcileResourceRecords, type ResourceRevalidation } from "./resource-revalidation";
import type { AnalysisProviderListCursorToken } from "../../api/list-cursor-token";
import type { AnalysisProviderListResult } from "../../api/analysis-provider-list";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import type { DiscoveryAttemptFailure } from "./discovery-failure";
import {
  completeAnalysisProviderDiscovery,
  analysisProviderDiscoveryScope,
  startAnalysisProviderDiscovery,
  type AnalysisProviderDiscoveryState,
  type AnalysisProviderReadTarget
} from "./analysis-provider-discovery-state";
import type { AnalysisProviderRequestScope } from "./analysis-provider-request-scope";
import type { ReadUpdate } from "./read-update";
import { sameAnalysisProviderRequestScope } from "./analysis-provider-request-scope";
import {
  carryRefreshRecency,
  currentRefreshTimestamp,
  settleRefreshRecency,
  type RefreshClock
} from "./refresh-recency";

export type AnalysisProviderReadAttempt = Readonly<{
  kind: AnalysisProviderReadTarget["kind"];
  running: Extract<AnalysisProviderDiscoveryState, { status: "running" }>;
}>;

type PublicStateController = Pick<
  PublishedStateController<AnalysisProviderDiscoveryState>,
  "read" | "subscribe"
>;

export type AnalysisProviderController = PublicStateController & Readonly<{
  beginRead: (
    scope: AnalysisProviderRequestScope,
    target: AnalysisProviderReadTarget
  ) => AnalysisProviderReadAttempt | undefined;
  ownsRead: (
    attempt: AnalysisProviderReadAttempt,
    currentScope: AnalysisProviderRequestScope | undefined
  ) => boolean;
  completeRead: (
    attempt: AnalysisProviderReadAttempt,
    currentScope: AnalysisProviderRequestScope | undefined,
    result:
      | Extract<AnalysisProviderListResult, { status: "success" }>
      | DiscoveryAttemptFailure,
    revalidation?: ResourceRevalidation<AnalysisProviderListCursorToken>
  ) => ReadUpdate<AnalysisProviderDiscoveryState> | undefined;
  reset: () => AnalysisProviderDiscoveryState;
}>;

const initialState: AnalysisProviderDiscoveryState = { status: "idle" };

export function createAnalysisProviderController(
  initial: AnalysisProviderDiscoveryState = initialState,
  now: RefreshClock = currentRefreshTimestamp
): AnalysisProviderController {
  const state = createPublishedStateController(initial);

  const beginRead = (
    scope: AnalysisProviderRequestScope,
    target: AnalysisProviderReadTarget
  ) => {
    const current = state.read();
    const started = startAnalysisProviderDiscovery(
      current,
      scope,
      target
    );
    if (started === undefined) return undefined;
    const previousScope = analysisProviderDiscoveryScope(current);
    const running = carryRefreshRecency(
      started.state,
      current,
      previousScope !== undefined &&
        sameAnalysisProviderRequestScope(previousScope, scope)
    ) as Extract<
      AnalysisProviderDiscoveryState,
      { status: "running" }
    >;
    const attempt = Object.freeze({ kind: target.kind, running });
    state.publish(running);
    return attempt;
  };

  const ownsRead = (
    attempt: AnalysisProviderReadAttempt,
    currentScope: AnalysisProviderRequestScope | undefined
  ) => {
    const current = state.read();
    if (current !== attempt.running || currentScope === undefined) return false;
    return sameAnalysisProviderRequestScope(
      currentScope,
      analysisProviderDiscoveryScope(attempt.running)!
    );
  };

  const completeRead = (
    attempt: AnalysisProviderReadAttempt,
    currentScope: AnalysisProviderRequestScope | undefined,
    result:
      | Extract<AnalysisProviderListResult, { status: "success" }>
      | DiscoveryAttemptFailure,
    revalidation: ResourceRevalidation<AnalysisProviderListCursorToken> = {}
  ) => {
    if (state.read() !== attempt.running || currentScope === undefined) {
      return undefined;
    }
    const attemptScope = analysisProviderDiscoveryScope(attempt.running)!;
    if (!sameAnalysisProviderRequestScope(currentScope, attemptScope)) {
      return undefined;
    }
    let update = completeAnalysisProviderDiscovery(
      result.status === "success" && attempt.kind === "refresh"
        ? { ...attempt.running, cursorHistory: revalidation.cursorHistory ?? [] } : attempt.running,
      currentScope,
      attempt.running.attempt,
      result
    );
    if (update === undefined) return undefined;
    if (update.state.status === "success") {
      update = { ...update, state: { ...update.state,
        providers: reconcileResourceRecords(attempt.running.providers, update.state.providers, item => item.providerRef),
        cursorHistory: revalidation.cursorHistory ?? update.state.cursorHistory
      } };
    }
    const discovery = settleRefreshRecency(
      update.state,
      attempt.running,
      update.state.status === "success" && attempt.kind === "refresh",
      now
    );
    const settled = Object.freeze({ ...update, state: discovery });
    state.publish(discovery);
    return settled;
  };

  const reset = () => {
    const current = state.read();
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
    reset
  });
}
