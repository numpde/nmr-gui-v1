import type {
  ProjectListItem,
  ProjectListResult
} from "../../api/project-list";
import type { ProjectListCursorToken } from "../../api/list-cursor-token";
import type { ProjectRef } from "../../api/project-ref";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import type {
  DiscoveryAttemptFailure
} from "./discovery-failure";
import {
  admitProjectSelection,
  projectDiscoveryUpdateFromResult,
  projectItemsForScope,
  projectPageTarget,
  projectSelectionTarget,
  runningProjectDiscovery,
  type ProjectDiscoveryState,
  type ProjectReadTarget,
  type ProjectSelectionTarget
} from "./project-discovery-state";
import { admitReadTarget } from "./page-target";
import type { ReadRejection } from "./read-update";
import {
  sameCredentialRequestScope,
  type CredentialRequestScope
} from "./credential-request-scope";

export type ProjectDirectoryState = Readonly<{
  discovery: ProjectDiscoveryState;
  selection: ProjectSelectionTarget | undefined;
}>;

export type ProjectDirectorySelectionChange = Readonly<{
  previous: ProjectSelectionTarget | undefined;
  current: ProjectSelectionTarget | undefined;
  changed: boolean;
}>;

export type ProjectDirectoryReadAttempt = Readonly<{
  running: Extract<ProjectDiscoveryState, { status: "running" }>;
  scope: CredentialRequestScope;
  previousProjects: readonly ProjectListItem[];
  cursorHistory: readonly ProjectListCursorToken[];
  loadingCursor?: ProjectListCursorToken;
}>;

export type ProjectDirectoryReadSettlement = Readonly<{
  rejection: ReadRejection | null;
  selection: ProjectDirectorySelectionChange;
}>;

type PublicStateController = Pick<
  PublishedStateController<ProjectDirectoryState>,
  "read" | "subscribe"
>;

export type ProjectDirectoryController = PublicStateController & Readonly<{
  beginRead: (
    scope: CredentialRequestScope,
    target: ProjectReadTarget
  ) => ProjectDirectoryReadAttempt | undefined;
  ownsRead: (attempt: ProjectDirectoryReadAttempt) => boolean;
  completeRead: (
    attempt: ProjectDirectoryReadAttempt,
    result:
      | Extract<ProjectListResult, { status: "success" }>
      | DiscoveryAttemptFailure,
    options: Readonly<{ allowAutomaticSelectionChange: boolean }>
  ) => ProjectDirectoryReadSettlement | undefined;
  select: (
    currentScope: CredentialRequestScope,
    candidate: ProjectSelectionTarget
  ) => ProjectDirectorySelectionChange | undefined;
  reset: () => ProjectDirectoryState;
}>;

const initialState: ProjectDirectoryState = {
  discovery: { status: "idle" },
  selection: undefined
};

function sameSelection(
  left: ProjectSelectionTarget | undefined,
  right: ProjectSelectionTarget | undefined
): boolean {
  return left === undefined || right === undefined
    ? left === right
    : left.selection === right.selection &&
      sameCredentialRequestScope(left.scope, right.scope);
}

function selectionChange(
  previous: ProjectSelectionTarget | undefined,
  current: ProjectSelectionTarget | undefined
): ProjectDirectorySelectionChange {
  return {
    previous,
    current,
    changed: !sameSelection(previous, current)
  };
}

function soleProject(
  state: ProjectDiscoveryState
): ProjectRef | undefined {
  return state.status === "success" &&
      state.nextCursor === null &&
      state.projects.length === 1
    ? state.projects[0]?.projectRef
    : undefined;
}

export function createProjectDirectoryController(
  initial: ProjectDirectoryState = initialState
): ProjectDirectoryController {
  const state = createPublishedStateController(initial);
  let activeAttempt: ProjectDirectoryReadAttempt | undefined;

  const revise = <Result>(
    operation: (current: ProjectDirectoryState) => Readonly<{
      state: ProjectDirectoryState;
      result?: Result;
    }>
  ): Result | undefined => {
    let result: Result | undefined;
    state.revise((current) => {
      const next = operation(current);
      result = next.result;
      return next.state;
    });
    return result;
  };

  const beginRead = (
    scope: CredentialRequestScope,
    target: ProjectReadTarget
  ): ProjectDirectoryReadAttempt | undefined => {
    const started = revise<ProjectDirectoryReadAttempt>((current) => {
      const admitted = admitReadTarget(
        projectPageTarget(current.discovery),
        scope,
        target,
        current.discovery.status === "running",
        sameCredentialRequestScope
      );
      if (admitted === undefined) return { state: current };
      const cursor = admitted.kind === "continuation"
        ? admitted.cursor
        : undefined;
      const cursorHistory = admitted.kind === "continuation"
        ? admitted.consumedCursors
        : [];
      const previousProjects = projectItemsForScope(current.discovery, scope);
      const running = runningProjectDiscovery(
        scope,
        previousProjects,
        cursorHistory,
        cursor
      ) as Extract<ProjectDiscoveryState, { status: "running" }>;
      const attempt = Object.freeze({
        running,
        scope,
        previousProjects,
        cursorHistory,
        ...(cursor === undefined ? {} : { loadingCursor: cursor })
      });
      return {
        state: Object.freeze({ ...current, discovery: running }),
        result: attempt
      };
    });
    if (started !== undefined) activeAttempt = started;
    return started;
  };

  const ownsRead = (attempt: ProjectDirectoryReadAttempt) => {
    const current = state.read();
    return activeAttempt === attempt && current.discovery === attempt.running;
  };

  const completeRead = (
    attempt: ProjectDirectoryReadAttempt,
    result:
      | Extract<ProjectListResult, { status: "success" }>
      | DiscoveryAttemptFailure,
    options: Readonly<{ allowAutomaticSelectionChange: boolean }>
  ) => {
    const settled = revise<ProjectDirectoryReadSettlement>((current) => {
      if (
        activeAttempt !== attempt ||
        current.discovery !== attempt.running
      ) return { state: current };
      const update = projectDiscoveryUpdateFromResult(
        result,
        attempt.scope,
        attempt.previousProjects,
        attempt.cursorHistory,
        attempt.loadingCursor
      );
      let selection = current.selection;
      if (
        options.allowAutomaticSelectionChange &&
        update.state.status === "success"
      ) {
        const sole = soleProject(update.state);
        if (selection === undefined && sole !== undefined) {
          selection = projectSelectionTarget(update.state, sole);
        } else if (selection !== undefined) {
          const selected = selection;
          const missing =
            update.state.nextCursor === null &&
            sameCredentialRequestScope(selected.scope, attempt.scope) &&
            selected.selection !== null &&
            !update.state.projects.some((project) =>
              project.projectRef === selected.selection
            );
          if (missing) selection = projectSelectionTarget(update.state, null);
        }
      }
      return {
        state: Object.freeze({
          discovery: update.state,
          selection
        }),
        result: Object.freeze({
          rejection: update.rejection,
          selection: selectionChange(current.selection, selection)
        })
      };
    });
    if (settled !== undefined) activeAttempt = undefined;
    return settled;
  };

  const select = (
    currentScope: CredentialRequestScope,
    candidate: ProjectSelectionTarget
  ) => {
    const current = state.read();
    const admitted = admitProjectSelection(
      current.discovery,
      currentScope,
      candidate
    );
    if (admitted === undefined) return undefined;
    if (sameSelection(current.selection, admitted)) return undefined;
    return revise<ProjectDirectorySelectionChange>((latest) => {
      if (sameSelection(latest.selection, admitted)) {
        return { state: latest };
      }
      return {
        state: Object.freeze({
          discovery: latest.discovery,
          selection: admitted
        }),
        result: selectionChange(latest.selection, admitted)
      };
    });
  };

  const reset = () => {
    activeAttempt = undefined;
    const next = Object.freeze(initialState);
    state.revise(() => next);
    return next;
  };

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    beginRead,
    ownsRead,
    completeRead,
    select,
    reset
  });
}
