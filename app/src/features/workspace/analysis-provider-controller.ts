import type {
  AnalysisProviderListItem,
  AnalysisProviderListResult
} from "../../api/analysis-provider-list";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import type { DiscoveryAttemptFailure } from "./discovery-failure";
import {
  completeAnalysisProviderDiscovery,
  analysisProviderDiscoveryScope,
  analysisProviderItemsForScope,
  startAnalysisProviderDiscovery,
  type AnalysisProviderDiscoveryState,
  type AnalysisProviderReadTarget
} from "./analysis-provider-discovery-state";
import type { AnalysisProviderRequestScope } from "./analysis-provider-request-scope";
import type { ReadUpdate } from "./read-update";
import { sameAnalysisProviderRequestScope } from "./analysis-provider-request-scope";

export type AnalysisProviderReadAttempt = Readonly<{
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
      | DiscoveryAttemptFailure
  ) => ReadUpdate<AnalysisProviderDiscoveryState> | undefined;
  itemsForScope: (
    scope: AnalysisProviderRequestScope
  ) => readonly AnalysisProviderListItem[];
  reset: () => AnalysisProviderDiscoveryState;
}>;

const initialState: AnalysisProviderDiscoveryState = { status: "idle" };

function scopeFromRunning(
  running: Extract<AnalysisProviderDiscoveryState, { status: "running" }>
): AnalysisProviderRequestScope {
  const scope = analysisProviderDiscoveryScope(running);
  if (scope === undefined) {
    throw new Error(
      "AnalysisProviderController running state has no request scope."
    );
  }
  return scope;
}

export function createAnalysisProviderController(
  initial: AnalysisProviderDiscoveryState = initialState
): AnalysisProviderController {
  const state = createPublishedStateController(initial);

  const beginRead = (
    scope: AnalysisProviderRequestScope,
    target: AnalysisProviderReadTarget
  ) => {
    const started = startAnalysisProviderDiscovery(
      state.read(),
      scope,
      target
    );
    if (started === undefined) return undefined;
    const attempt = Object.freeze({ running: started.state });
    state.publish(started.state);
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
      scopeFromRunning(attempt.running)
    );
  };

  const completeRead = (
    attempt: AnalysisProviderReadAttempt,
    currentScope: AnalysisProviderRequestScope | undefined,
    result:
      | Extract<AnalysisProviderListResult, { status: "success" }>
      | DiscoveryAttemptFailure
  ) => {
    if (state.read() !== attempt.running || currentScope === undefined) {
      return undefined;
    }
    const attemptScope = scopeFromRunning(attempt.running);
    if (!sameAnalysisProviderRequestScope(currentScope, attemptScope)) {
      return undefined;
    }
    const update = completeAnalysisProviderDiscovery(
      attempt.running,
      currentScope,
      attempt.running.attempt,
      result
    );
    if (update === undefined) {
      throw new Error(
        "AnalysisProviderController policy rejected an owned read settlement."
      );
    }
    state.publish(update.state);
    return update;
  };

  const itemsForScope = (scope: AnalysisProviderRequestScope) =>
    analysisProviderItemsForScope(state.read(), scope);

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
    itemsForScope,
    reset
  });
}
