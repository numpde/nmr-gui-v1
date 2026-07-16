import type { ProjectListItem } from "../../api/project-list";
import type { ProjectListCursorToken } from "../../api/list-cursor-token";
import type { ResourceRef } from "../../api/resource-ref";
import type { DiscoveryFailure } from "./discovery-failure";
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
