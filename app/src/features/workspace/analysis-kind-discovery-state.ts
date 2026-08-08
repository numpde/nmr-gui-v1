import type {
  AnalysisKindListItem,
  AnalysisKindListResult
} from "../../api/analysis-kind-list";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { AnalysisKindListCursorToken } from "../../api/list-cursor-token";
import {
  sameProjectRequestScope,
  type ProjectRequestScope
} from "./project-request-scope";
import {
  advanceCursorHistory,
  pageTarget,
  type PageTarget,
  type ReadTarget
} from "./page-target";
import type {
  DiscoveryAttemptFailure,
  DiscoveryFailure
} from "./discovery-failure";
import {
  admitSelectionTarget,
  selectionTarget,
  type SelectionTarget
} from "./selection-target";
import type { ReadUpdate } from "./read-update";
import type { RefreshRecency } from "./refresh-recency";

type AnalysisKindDiscoveryFailure = ProjectRequestScope & DiscoveryFailure & {
  analysisKinds: readonly AnalysisKindListItem[];
  cursorHistory: readonly AnalysisKindListCursorToken[];
  retryCursor?: AnalysisKindListCursorToken;
};

type RunningAnalysisKindDiscovery =
  | {
      status: "running";
      analysisKinds: readonly AnalysisKindListItem[];
      cursorHistory: readonly AnalysisKindListCursorToken[];
      loadingCursor?: never;
    }
  | {
      status: "running";
      analysisKinds: readonly AnalysisKindListItem[];
      cursorHistory: readonly AnalysisKindListCursorToken[];
      loadingCursor: AnalysisKindListCursorToken;
    };

export type AnalysisKindDiscoveryState =
  | { status: "idle" }
  | (RefreshRecency & (
      | (ProjectRequestScope & RunningAnalysisKindDiscovery)
      | (ProjectRequestScope & {
          status: "success";
          httpStatus: 200;
          analysisKinds: readonly AnalysisKindListItem[];
          cursorHistory: readonly AnalysisKindListCursorToken[];
          nextCursor: AnalysisKindListCursorToken | null;
        })
      | AnalysisKindDiscoveryFailure
    ));

export type AnalysisKindPageTarget = PageTarget<
  ProjectRequestScope,
  AnalysisKindListCursorToken
>;
export type AnalysisKindReadTarget = ReadTarget<
  ProjectRequestScope,
  AnalysisKindListCursorToken
>;
export type AnalysisKindSelectionTarget = SelectionTarget<
  ProjectRequestScope,
  AnalysisKindRef | null
>;
type AnalysisKindDiscoveryResult =
  | Extract<AnalysisKindListResult, { status: "success" }>
  | DiscoveryAttemptFailure;

export function analysisKindRequestScope(
  state: AnalysisKindDiscoveryState
): ProjectRequestScope | undefined {
  return "projectRef" in state
    ? {
        apiOrigin: state.apiOrigin,
        credentialRevision: state.credentialRevision,
        principalRef: state.principalRef,
        projectRef: state.projectRef
      }
    : undefined;
}

export function analysisKindItemsForScope(
  state: AnalysisKindDiscoveryState,
  scope: ProjectRequestScope
): readonly AnalysisKindListItem[] {
  const publishedScope = analysisKindRequestScope(state);
  return state.status !== "idle" &&
      publishedScope !== undefined &&
      sameProjectRequestScope(publishedScope, scope)
    ? state.analysisKinds
    : [];
}

export function runningAnalysisKindDiscovery(
  scope: ProjectRequestScope,
  analysisKinds: readonly AnalysisKindListItem[],
  cursorHistory: readonly AnalysisKindListCursorToken[],
  cursor?: AnalysisKindListCursorToken
): AnalysisKindDiscoveryState {
  return {
    status: "running",
    ...scope,
    analysisKinds,
    cursorHistory,
    ...(cursor === undefined ? {} : { loadingCursor: cursor })
  };
}

export function analysisKindPageTarget(
  state: AnalysisKindDiscoveryState
): AnalysisKindPageTarget | undefined {
  if (state.status === "idle" || state.status === "running") return undefined;
  const scope = analysisKindRequestScope(state);
  if (scope === undefined) return undefined;
  const cursor = state.status === "success"
    ? state.nextCursor
    : "retryCursor" in state
      ? state.retryCursor
      : undefined;
  return pageTarget(scope, cursor, state.cursorHistory);
}

export function analysisKindSelectionTarget(
  state: AnalysisKindDiscoveryState,
  selection: AnalysisKindRef | null
): AnalysisKindSelectionTarget | undefined {
  if (
    state.status === "idle" ||
    state.status === "malformed-success" ||
    state.status === "aggregation-conflict"
  ) return undefined;
  const scope = analysisKindRequestScope(state);
  if (scope === undefined) return undefined;
  if (
    selection !== null &&
    !state.analysisKinds.some((kind) => kind.analysisKindRef === selection)
  ) {
    return undefined;
  }
  return selectionTarget(scope, selection);
}

export function admitAnalysisKindSelection(
  state: AnalysisKindDiscoveryState,
  currentScope: ProjectRequestScope,
  candidate: AnalysisKindSelectionTarget
): AnalysisKindSelectionTarget | undefined {
  return admitSelectionTarget(
    analysisKindSelectionTarget(state, candidate.selection),
    currentScope,
    candidate,
    sameProjectRequestScope
  );
}

export function analysisKindDiscoveryUpdateFromResult(
  result: AnalysisKindDiscoveryResult,
  scope: ProjectRequestScope,
  previousKinds: readonly AnalysisKindListItem[],
  cursorHistory: readonly AnalysisKindListCursorToken[],
  retryCursor?: AnalysisKindListCursorToken
): ReadUpdate<AnalysisKindDiscoveryState> {
  if (result.status === "success") {
    if (result.response.projectRef !== scope.projectRef) {
      const rejection = {
        cause: "malformed-response" as const,
        responseStatus: result.httpStatus,
        message: "Analysis-kind response Project did not match the request."
      };
      return {
        state: {
          status: "malformed-success",
          ...scope,
          httpStatus: result.httpStatus,
          title: rejection.message,
          analysisKinds: previousKinds,
          cursorHistory,
          ...(retryCursor === undefined ? {} : { retryCursor })
        },
        rejection
      };
    }
    const analysisKinds = appendExactAnalysisKinds(
      retryCursor === undefined ? [] : previousKinds,
      result.response.analysisKinds
    );
    if (analysisKinds === undefined) {
      const rejection = {
        cause: "aggregation-conflict" as const,
        responseStatus: result.httpStatus,
        message: "Conflicting AnalysisKind metadata was returned."
      };
      return {
        state: {
          status: "aggregation-conflict",
          httpStatus: result.httpStatus,
          title: rejection.message,
          ...scope,
          analysisKinds: previousKinds,
          cursorHistory,
          ...(retryCursor === undefined ? {} : { retryCursor })
        },
        rejection
      };
    }
    const advancedHistory = advanceCursorHistory(
      cursorHistory,
      retryCursor,
      result.response.nextCursor
    );
    if (advancedHistory === undefined) {
      const rejection = {
        cause: "malformed-response" as const,
        responseStatus: result.httpStatus,
        message: "Analysis-kind response repeated an already consumed cursor."
      };
      return {
        state: {
          status: "malformed-success",
          ...scope,
          httpStatus: result.httpStatus,
          title: rejection.message,
          analysisKinds: previousKinds,
          cursorHistory,
          ...(retryCursor === undefined ? {} : { retryCursor })
        },
        rejection
      };
    }
    return {
      state: {
        status: "success",
        httpStatus: result.httpStatus,
        ...scope,
        analysisKinds,
        cursorHistory: advancedHistory,
        nextCursor: result.response.nextCursor
      },
      rejection: null
    };
  }
  return {
    state: {
      ...result,
    ...scope,
    analysisKinds: previousKinds,
    cursorHistory,
      ...(retryCursor === undefined ? {} : { retryCursor })
    },
    rejection: null
  };
}

function appendExactAnalysisKinds(
  existing: readonly AnalysisKindListItem[],
  incoming: readonly AnalysisKindListItem[]
): readonly AnalysisKindListItem[] | undefined {
  const byRef = new Map(existing.map((item) => [item.analysisKindRef, item]));
  const appended = [...existing];
  for (const item of incoming) {
    const previous = byRef.get(item.analysisKindRef);
    if (previous !== undefined) {
      if (previous.name !== item.name) return undefined;
      continue;
    }
    byRef.set(item.analysisKindRef, item);
    appended.push(item);
  }
  return Object.freeze(appended);
}
