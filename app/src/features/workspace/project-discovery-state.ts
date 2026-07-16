import type {
  ProjectListItem,
  ProjectListResult
} from "../../api/project-list";
import type { ProjectListCursorToken } from "../../api/list-cursor-token";
import type { ResourceRef } from "../../api/resource-ref";
import type {
  DiscoveryAttemptFailure,
  DiscoveryFailure
} from "./discovery-failure";
import { pageTarget, type PageTarget, type ReadTarget } from "./page-target";
import {
  admitSelectionTarget,
  selectionTarget,
  type SelectionTarget
} from "./selection-target";
import {
  sameCredentialRequestScope,
  type CredentialRequestScope
} from "./credential-request-scope";

type ProjectDiscoveryFailure = CredentialRequestScope & DiscoveryFailure & {
  projects: ProjectListItem[];
  retryCursor?: ProjectListCursorToken;
};

type RunningProjectDiscovery =
  | { status: "running"; projects: ProjectListItem[]; loadingCursor?: never }
  | {
      status: "running";
      projects: ProjectListItem[];
      loadingCursor: ProjectListCursorToken;
    };

export type ProjectDiscoveryState =
  | { status: "idle" }
  | (CredentialRequestScope & RunningProjectDiscovery)
  | (CredentialRequestScope & {
      status: "success";
      httpStatus: number;
      projects: ProjectListItem[];
      nextCursor: ProjectListCursorToken | null;
    })
  | ProjectDiscoveryFailure;

export type ProjectPageTarget = PageTarget<
  CredentialRequestScope,
  ProjectListCursorToken
>;
export type ProjectReadTarget = ReadTarget<
  CredentialRequestScope,
  ProjectListCursorToken
>;
export type ProjectSelectionTarget = SelectionTarget<
  CredentialRequestScope,
  ResourceRef | null
>;
type ProjectDiscoveryResult =
  | Extract<ProjectListResult, { status: "success" }>
  | DiscoveryAttemptFailure;

export function projectDiscoveryScope(
  state: ProjectDiscoveryState
): CredentialRequestScope | undefined {
  return "apiOrigin" in state
    ? {
        apiOrigin: state.apiOrigin,
        credentialRevision: state.credentialRevision,
        principalRef: state.principalRef
      }
    : undefined;
}

export function projectItemsForScope(
  state: ProjectDiscoveryState,
  scope: CredentialRequestScope
): ProjectListItem[] {
  const publishedScope = projectDiscoveryScope(state);
  return state.status !== "idle" &&
      publishedScope !== undefined &&
      sameCredentialRequestScope(publishedScope, scope)
    ? state.projects
    : [];
}

export function runningProjectDiscovery(
  scope: CredentialRequestScope,
  projects: ProjectListItem[],
  cursor?: ProjectListCursorToken
): ProjectDiscoveryState {
  return {
    status: "running",
    ...scope,
    projects,
    ...(cursor === undefined ? {} : { loadingCursor: cursor })
  };
}

export function projectPageTarget(
  state: ProjectDiscoveryState
): ProjectPageTarget | undefined {
  const scope = projectDiscoveryScope(state);
  if (scope === undefined || state.status === "running") return undefined;
  const cursor = state.status === "success"
    ? state.nextCursor
    : "retryCursor" in state
      ? state.retryCursor
      : undefined;
  return pageTarget(scope, cursor);
}

export function projectSelectionTarget(
  state: ProjectDiscoveryState,
  selection: ResourceRef | null
): ProjectSelectionTarget | undefined {
  if (state.status === "idle") return undefined;
  const scope = projectDiscoveryScope(state);
  if (scope === undefined) return undefined;
  if (
    selection !== null &&
    !state.projects.some((project) => project.projectRef === selection)
  ) return undefined;
  return selectionTarget(scope, selection);
}

export function admitProjectSelection(
  state: ProjectDiscoveryState,
  currentScope: CredentialRequestScope,
  candidate: ProjectSelectionTarget
): ProjectSelectionTarget | undefined {
  return admitSelectionTarget(
    projectSelectionTarget(state, candidate.selection),
    currentScope,
    candidate,
    sameCredentialRequestScope
  );
}

export function projectDiscoveryStateFromResult(
  result: ProjectDiscoveryResult,
  scope: CredentialRequestScope,
  previousProjects: ProjectListItem[],
  retryCursor?: ProjectListCursorToken
): ProjectDiscoveryState {
  if (result.status === "success") {
    return {
      status: "success",
      ...scope,
      httpStatus: result.httpStatus,
      projects: retryCursor === undefined
        ? result.response.projects
        : appendUniqueProjects(previousProjects, result.response.projects),
      nextCursor: result.response.nextCursor
    };
  }
  return {
    ...result,
    ...scope,
    projects: previousProjects,
    ...(retryCursor === undefined ? {} : { retryCursor })
  };
}

function appendUniqueProjects(
  existing: readonly ProjectListItem[],
  incoming: readonly ProjectListItem[]
): ProjectListItem[] {
  const seen = new Set(existing.map((item) => item.projectRef));
  const appended = incoming.filter((item) => {
    if (seen.has(item.projectRef)) return false;
    seen.add(item.projectRef);
    return true;
  });
  return [...existing, ...appended];
}
