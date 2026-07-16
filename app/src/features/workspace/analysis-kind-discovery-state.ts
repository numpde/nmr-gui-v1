import type { AnalysisKindListItem } from "../../api/analysis-kind-list";
import type { AnalysisKindListCursorToken } from "../../api/list-cursor-token";
import {
  type ProjectRequestScope
} from "./project-request-scope";
import { pageTarget, type PageTarget, type ReadTarget } from "./page-target";
import type { DiscoveryFailure } from "./discovery-failure";

type AnalysisKindDiscoveryFailure = ProjectRequestScope & DiscoveryFailure & {
  analysisKinds: AnalysisKindListItem[];
  retryCursor?: AnalysisKindListCursorToken;
};

type RunningAnalysisKindDiscovery =
  | {
      status: "running";
      analysisKinds: AnalysisKindListItem[];
      loadingCursor?: never;
    }
  | {
      status: "running";
      analysisKinds: AnalysisKindListItem[];
      loadingCursor: AnalysisKindListCursorToken;
    };

export type AnalysisKindDiscoveryState =
  | { status: "idle" }
  | (ProjectRequestScope & RunningAnalysisKindDiscovery)
  | (ProjectRequestScope & {
      status: "success";
      httpStatus: number;
      analysisKinds: AnalysisKindListItem[];
      nextCursor: AnalysisKindListCursorToken | null;
    })
  | AnalysisKindDiscoveryFailure;

export type AnalysisKindPageTarget = PageTarget<
  ProjectRequestScope,
  AnalysisKindListCursorToken
>;
export type AnalysisKindReadTarget = ReadTarget<
  ProjectRequestScope,
  AnalysisKindListCursorToken
>;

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

export function runningAnalysisKindDiscovery(
  scope: ProjectRequestScope,
  analysisKinds: AnalysisKindListItem[],
  cursor?: AnalysisKindListCursorToken
): AnalysisKindDiscoveryState {
  return {
    status: "running",
    ...scope,
    analysisKinds,
    ...(cursor === undefined ? {} : { loadingCursor: cursor })
  };
}

export function analysisKindPageTarget(
  state: AnalysisKindDiscoveryState
): AnalysisKindPageTarget | undefined {
  const scope = analysisKindRequestScope(state);
  if (scope === undefined || state.status === "running") return undefined;
  const cursor = state.status === "success"
    ? state.nextCursor
    : "retryCursor" in state
      ? state.retryCursor
      : undefined;
  return pageTarget(scope, cursor);
}
