import type {
  AnalysisProviderListItem,
  AnalysisProviderListResult
} from "../../api/analysis-provider-list";
import type { AnalysisProviderListCursorToken } from "../../api/list-cursor-token";
import type { DiscoveryAttemptFailure } from "./discovery-failure";
import {
  admitReadTarget,
  advanceCursorHistory,
  pageTarget,
  type PageTarget,
  type ReadTarget
} from "./page-target";
import type { ReadUpdate } from "./read-update";
import type { RefreshRecency } from "./refresh-recency";
import {
  sameAnalysisProviderRequestScope,
  type AnalysisProviderRequestScope
} from "./analysis-provider-request-scope";

type AnalysisProviderDiscoveryResult =
  | Extract<AnalysisProviderListResult, { status: "success" }>
  | DiscoveryAttemptFailure;

export type AnalysisProviderReadTarget = ReadTarget<
  AnalysisProviderRequestScope,
  AnalysisProviderListCursorToken
>;

export type AnalysisProviderPageTarget = PageTarget<
  AnalysisProviderRequestScope,
  AnalysisProviderListCursorToken
>;

export type AnalysisProviderDiscoveryAttempt = Readonly<{
  kind: "analysis-provider-discovery";
}>;

type ProviderEvidence = Readonly<{
  providers: readonly AnalysisProviderListItem[];
  cursorHistory: readonly AnalysisProviderListCursorToken[];
}>;

type RetainedCompleteProviderEvidence = Readonly<{
  retainedCompleteProviders?: true;
}>;

type ProviderFailure = AnalysisProviderRequestScope &
  DiscoveryAttemptFailure &
  ProviderEvidence &
  RetainedCompleteProviderEvidence & {
    retryCursor?: AnalysisProviderListCursorToken;
  };

export type AnalysisProviderDiscoveryState =
  | { status: "idle" }
  | (RefreshRecency & (
      | (AnalysisProviderRequestScope & ProviderEvidence & {
          status: "running";
          attempt: AnalysisProviderDiscoveryAttempt;
          loadingCursor?: AnalysisProviderListCursorToken;
        } & RetainedCompleteProviderEvidence)
      | (AnalysisProviderRequestScope & ProviderEvidence & {
          status: "success";
          httpStatus: 200;
          nextCursor: AnalysisProviderListCursorToken | null;
        })
      | ProviderFailure
    ));

export function analysisProviderDiscoveryScope(
  state: AnalysisProviderDiscoveryState
): AnalysisProviderRequestScope | undefined {
  return "analysisKindRef" in state
    ? {
        apiOrigin: state.apiOrigin,
        credentialRevision: state.credentialRevision,
        principalRef: state.principalRef,
        projectRef: state.projectRef,
        analysisKindRef: state.analysisKindRef
      }
    : undefined;
}

export function analysisProviderItemsForScope(
  state: AnalysisProviderDiscoveryState,
  scope: AnalysisProviderRequestScope
): readonly AnalysisProviderListItem[] {
  return state.status !== "idle" &&
      sameAnalysisProviderRequestScope(state, scope)
    ? state.providers
    : [];
}

export function analysisProviderItemsAreCompleteForScope(
  state: AnalysisProviderDiscoveryState,
  scope: AnalysisProviderRequestScope
): boolean {
  const publishedScope = analysisProviderDiscoveryScope(state);
  return state.status !== "idle" &&
    publishedScope !== undefined &&
    sameAnalysisProviderRequestScope(publishedScope, scope) &&
    (state.status === "success"
      ? state.nextCursor === null
      : state.retainedCompleteProviders === true);
}

export function analysisProviderPageTarget(
  state: AnalysisProviderDiscoveryState
): AnalysisProviderPageTarget | undefined {
  if (state.status === "idle" || state.status === "running") return undefined;
  const scope = analysisProviderDiscoveryScope(state);
  const cursor = state.status === "success"
    ? state.nextCursor
    : state.retryCursor;
  return pageTarget(scope, cursor, state.cursorHistory);
}

export function startAnalysisProviderDiscovery(
  state: AnalysisProviderDiscoveryState,
  currentScope: AnalysisProviderRequestScope,
  target: AnalysisProviderReadTarget
): Readonly<{
  state: Extract<AnalysisProviderDiscoveryState, { status: "running" }>;
  attempt: AnalysisProviderDiscoveryAttempt;
}> | undefined {
  const admitted = admitReadTarget(
    analysisProviderPageTarget(state),
    currentScope,
    target,
    state.status === "running" && target.kind !== "refresh",
    sameAnalysisProviderRequestScope
  );
  if (admitted === undefined) return undefined;
  const providers = analysisProviderItemsForScope(state, currentScope);
  const providersComplete = analysisProviderItemsAreCompleteForScope(
    state,
    currentScope
  );
  const cursorHistory = state.status !== "idle" && analysisProviderDiscoveryScope(state) !== undefined &&
      sameAnalysisProviderRequestScope(analysisProviderDiscoveryScope(state)!, currentScope)
    ? state.cursorHistory : [];
  const attempt = Object.freeze({ kind: "analysis-provider-discovery" as const });
  return Object.freeze({
    attempt,
    state: {
      status: "running",
      ...currentScope,
      providers,
      cursorHistory,
      attempt,
      ...(providersComplete ? { retainedCompleteProviders: true as const } : {}),
      ...(admitted.kind === "continuation"
        ? { loadingCursor: admitted.cursor }
        : {})
    }
  });
}

export function completeAnalysisProviderDiscovery(
  state: AnalysisProviderDiscoveryState,
  currentScope: AnalysisProviderRequestScope,
  attempt: AnalysisProviderDiscoveryAttempt,
  result: AnalysisProviderDiscoveryResult
): ReadUpdate<AnalysisProviderDiscoveryState> | undefined {
  if (!ownsCurrentAttempt(state, currentScope, attempt)) return undefined;
  const requestedCursor = state.loadingCursor;
  if (result.status !== "success") {
    return {
      state: {
        ...result,
        ...currentScope,
        providers: state.providers,
        cursorHistory: state.cursorHistory,
        ...(state.retainedCompleteProviders === true
          ? { retainedCompleteProviders: true as const }
          : {}),
        ...(requestedCursor === undefined ? {} : { retryCursor: requestedCursor })
      },
      rejection: null
    };
  }
  return successfulProviderDiscoveryUpdate(
    result,
    currentScope,
    state.providers,
    requestedCursor === undefined ? [] : state.cursorHistory,
    requestedCursor
  );
}

function ownsCurrentAttempt(
  state: AnalysisProviderDiscoveryState,
  currentScope: AnalysisProviderRequestScope,
  attempt: AnalysisProviderDiscoveryAttempt
): state is Extract<AnalysisProviderDiscoveryState, { status: "running" }> {
  const stateScope = analysisProviderDiscoveryScope(state);
  return state.status === "running" &&
    state.attempt === attempt &&
    stateScope !== undefined &&
    sameAnalysisProviderRequestScope(stateScope, currentScope);
}

function successfulProviderDiscoveryUpdate(
  result: Extract<AnalysisProviderListResult, { status: "success" }>,
  scope: AnalysisProviderRequestScope,
  previousProviders: readonly AnalysisProviderListItem[],
  previousCursorHistory: readonly AnalysisProviderListCursorToken[],
  requestedCursor: AnalysisProviderListCursorToken | undefined
): ReadUpdate<AnalysisProviderDiscoveryState> {
  const cursorHistory = advanceCursorHistory(
    previousCursorHistory,
    requestedCursor,
    result.response.nextCursor
  );
  if (cursorHistory === undefined) {
    return repeatedCursorUpdate(
      scope,
      previousProviders,
      previousCursorHistory,
      requestedCursor
    );
  }
  const providers = requestedCursor === undefined
    ? result.response.providers
    : appendUnseenProviders(previousProviders, result.response.providers);
  return {
    state: {
      status: "success",
      httpStatus: result.httpStatus,
      ...scope,
      providers,
      cursorHistory,
      nextCursor: result.response.nextCursor
    },
    rejection: null
  };
}

function repeatedCursorUpdate(
  scope: AnalysisProviderRequestScope,
  providers: readonly AnalysisProviderListItem[],
  cursorHistory: readonly AnalysisProviderListCursorToken[],
  requestedCursor: AnalysisProviderListCursorToken | undefined
): ReadUpdate<AnalysisProviderDiscoveryState> {
  const message = "Analysis-provider response repeated an already consumed cursor.";
  return {
    state: {
      status: "malformed-success",
      ...scope,
      httpStatus: 200,
      title: message,
      providers,
      cursorHistory,
      ...(requestedCursor === undefined ? {} : { retryCursor: requestedCursor })
    },
    rejection: {
      cause: "malformed-response",
      responseStatus: 200,
      message
    }
  };
}

function appendUnseenProviders(
  existing: readonly AnalysisProviderListItem[],
  incoming: readonly AnalysisProviderListItem[]
): readonly AnalysisProviderListItem[] {
  const seen = new Set(existing.map((item) => item.providerRef));
  return Object.freeze([
    ...existing,
    ...incoming.filter((item) => {
      if (seen.has(item.providerRef)) return false;
      seen.add(item.providerRef);
      return true;
    })
  ]);
}
