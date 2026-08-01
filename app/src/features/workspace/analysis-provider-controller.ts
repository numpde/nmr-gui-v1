import type {
  AnalysisProviderListResult
} from "../../api/analysis-provider-list";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import type { DiscoveryAttemptFailure } from "./discovery-failure";
import {
  completeAnalysisProviderDiscovery,
  startAnalysisProviderDiscovery,
  type AnalysisProviderDiscoveryAttempt,
  type AnalysisProviderDiscoveryState,
  type AnalysisProviderReadTarget
} from "./analysis-provider-discovery-state";
import type { AnalysisProviderRequestScope } from "./analysis-provider-request-scope";
import type { ReadUpdate } from "./read-update";
import { sameAnalysisProviderRequestScope } from "./analysis-provider-request-scope";

export type AnalysisProviderReadAttempt = Readonly<{
  running: Extract<AnalysisProviderDiscoveryState, { status: "running" }>;
  scope: AnalysisProviderRequestScope;
  attempt: AnalysisProviderDiscoveryAttempt;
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
  reset: () => AnalysisProviderDiscoveryState;
}>;

const initialState: AnalysisProviderDiscoveryState = { status: "idle" };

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
    const attempt = Object.freeze({
      running: started.state,
      scope,
      attempt: started.attempt
    });
    state.publish(started.state);
    return attempt;
  };

  const ownsRead = (
    attempt: AnalysisProviderReadAttempt,
    currentScope: AnalysisProviderRequestScope | undefined
  ) => {
    const current = state.read();
    return current === attempt.running &&
      currentScope !== undefined &&
      sameAnalysisProviderRequestScope(currentScope, attempt.scope);
  };

  const completeRead = (
    attempt: AnalysisProviderReadAttempt,
    currentScope: AnalysisProviderRequestScope | undefined,
    result:
      | Extract<AnalysisProviderListResult, { status: "success" }>
      | DiscoveryAttemptFailure
  ) => {
    if (
      state.read() !== attempt.running ||
      currentScope === undefined ||
      !sameAnalysisProviderRequestScope(currentScope, attempt.scope)
    ) return undefined;
    const update = completeAnalysisProviderDiscovery(
      attempt.running,
      currentScope,
      attempt.attempt,
      result
    );
    if (update !== undefined) {
      state.publish(update.state);
    }
    return update;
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
