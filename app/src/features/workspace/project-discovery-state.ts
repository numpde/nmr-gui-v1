import type {
  ProjectListItem,
  ProjectListResult
} from "../../api/project-list";
import type { ProjectListCursorToken } from "../../api/list-cursor-token";
import type { ProjectRef } from "../../api/project-ref";
import type {
  DiscoveryAttemptFailure,
  DiscoveryFailure
} from "./discovery-failure";
import {
  advanceCursorHistory,
  pageTarget,
  type PageTarget,
  type ReadTarget
} from "./page-target";
import {
  admitSelectionTarget,
  selectionTarget,
  type SelectionTarget
} from "./selection-target";
import {
  sameCredentialRequestScope,
  type CredentialRequestScope
} from "./credential-request-scope";
import type { ReadUpdate } from "./read-update";
import type { RefreshRecency } from "./refresh-recency";

type ProjectDiscoveryFailure = CredentialRequestScope & DiscoveryFailure & {
  projects: readonly ProjectListItem[];
  cursorHistory: readonly ProjectListCursorToken[];
  retryCursor?: ProjectListCursorToken;
};

type RunningProjectDiscovery =
  | {
      status: "running";
      projects: readonly ProjectListItem[];
      cursorHistory: readonly ProjectListCursorToken[];
      loadingCursor?: never;
    }
  | {
      status: "running";
      projects: readonly ProjectListItem[];
      cursorHistory: readonly ProjectListCursorToken[];
      loadingCursor: ProjectListCursorToken;
    };

export type ProjectDiscoveryState =
  | { status: "idle" }
  | (RefreshRecency & (
      | (CredentialRequestScope & RunningProjectDiscovery)
      | (CredentialRequestScope & {
          status: "success";
          httpStatus: 200;
          projects: readonly ProjectListItem[];
          cursorHistory: readonly ProjectListCursorToken[];
          nextCursor: ProjectListCursorToken | null;
        })
      | ProjectDiscoveryFailure
    ));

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
  ProjectRef | null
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
): readonly ProjectListItem[] {
  return state.status !== "idle" &&
      sameCredentialRequestScope(state, scope)
    ? state.projects
    : [];
}

export function runningProjectDiscovery(
  scope: CredentialRequestScope,
  projects: readonly ProjectListItem[],
  cursorHistory: readonly ProjectListCursorToken[],
  cursor?: ProjectListCursorToken
): ProjectDiscoveryState {
  return {
    status: "running",
    ...scope,
    projects,
    cursorHistory,
    ...(cursor === undefined ? {} : { loadingCursor: cursor })
  };
}

export function projectDiscoveryRefreshRunning(
  state: ProjectDiscoveryState
): boolean {
  return state.status === "running" && state.loadingCursor === undefined;
}

export function projectPageTarget(
  state: ProjectDiscoveryState
): ProjectPageTarget | undefined {
  if (state.status === "idle" || state.status === "running") return undefined;
  const cursor = state.status === "success"
    ? state.nextCursor
    : "retryCursor" in state
      ? state.retryCursor
      : undefined;
  return pageTarget(projectDiscoveryScope(state), cursor, state.cursorHistory);
}

export function projectSelectionTarget(
  state: ProjectDiscoveryState,
  selection: ProjectRef | null
): ProjectSelectionTarget | undefined {
  if (state.status === "idle") return undefined;
  if (
    selection !== null &&
    !state.projects.some((project) => project.projectRef === selection)
  ) return undefined;
  return selectionTarget(projectDiscoveryScope(state)!, selection);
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

export function projectDiscoveryUpdateFromResult(
  result: ProjectDiscoveryResult,
  scope: CredentialRequestScope,
  previousProjects: readonly ProjectListItem[],
  cursorHistory: readonly ProjectListCursorToken[],
  retryCursor?: ProjectListCursorToken
): ReadUpdate<ProjectDiscoveryState> {
  if (result.status === "success") {
    const advancedHistory = advanceCursorHistory(
      cursorHistory,
      retryCursor,
      result.response.nextCursor
    );
    if (advancedHistory === undefined) {
      const rejection = {
        cause: "malformed-response" as const,
        responseStatus: result.httpStatus,
        message: "Project-list response repeated an already consumed cursor."
      };
      return {
        state: {
          status: "malformed-success",
          ...scope,
          httpStatus: result.httpStatus,
          title: rejection.message,
          projects: previousProjects,
          cursorHistory,
          ...(retryCursor === undefined ? {} : { retryCursor })
        },
        rejection
      };
    }
    const projects = appendExactProjects(
      retryCursor === undefined ? [] : previousProjects,
      result.response.projects
    );
    if (projects === undefined) {
      const rejection = {
        cause: "aggregation-conflict" as const,
        responseStatus: result.httpStatus,
        message: "Conflicting Project metadata was returned."
      };
      return {
        state: {
          status: "aggregation-conflict",
          ...scope,
          httpStatus: result.httpStatus,
          title: rejection.message,
          projects: previousProjects,
          cursorHistory,
          ...(retryCursor === undefined ? {} : { retryCursor })
        },
        rejection
      };
    }
    return {
      state: {
        status: "success",
        ...scope,
        httpStatus: result.httpStatus,
        projects,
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
      projects: previousProjects,
      cursorHistory,
      ...(retryCursor === undefined ? {} : { retryCursor })
    },
    rejection: null
  };
}

function appendExactProjects(
  existing: readonly ProjectListItem[],
  incoming: readonly ProjectListItem[]
): readonly ProjectListItem[] | undefined {
  const byRef = new Map(existing.map((item) => [item.projectRef, item]));
  const appended = [...existing];
  for (const item of incoming) {
    const previous = byRef.get(item.projectRef);
    if (previous !== undefined) {
      if (previous.description !== item.description) return undefined;
      continue;
    }
    byRef.set(item.projectRef, item);
    appended.push(item);
  }
  return Object.freeze(appended);
}
