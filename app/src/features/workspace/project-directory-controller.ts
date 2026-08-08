import type {
  ProjectListResult
} from "../../api/project-list";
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
  projectDiscoveryScope,
  projectSelectionTarget,
  runningProjectDiscovery,
  type ProjectDiscoveryState,
  type ProjectReadTarget,
  type ProjectSelectionTarget
} from "./project-discovery-state";
import { admitReadTarget } from "./page-target";
import type { ReadRejection } from "./read-update";
import {
  carryRefreshRecency,
  currentRefreshTimestamp,
  settleRefreshRecency,
  type RefreshClock
} from "./refresh-recency";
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
  kind: ProjectReadTarget["kind"];
  running: Extract<ProjectDiscoveryState, { status: "running" }>;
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
  selectRef: (
    currentScope: CredentialRequestScope,
    projectRef: ProjectRef | null
  ) => ProjectDirectorySelectionChange | undefined;
  reset: () => ProjectDirectoryState;
}>;

const initialState: ProjectDirectoryState = {
  discovery: { status: "idle" },
  selection: undefined
};

function scopeFromRunningProjectDiscovery(
  running: Extract<ProjectDiscoveryState, { status: "running" }>
): CredentialRequestScope {
  const scope = projectDiscoveryScope(running);
  if (scope === undefined) {
    throw new Error(
      "ProjectDirectoryController running discovery has no request scope."
    );
  }
  return scope;
}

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
  initial: ProjectDirectoryState = initialState,
  now: RefreshClock = currentRefreshTimestamp
): ProjectDirectoryController {
  const state = createPublishedStateController(initial);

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
      const previousScope = projectDiscoveryScope(current.discovery);
      const running = carryRefreshRecency(
        runningProjectDiscovery(
          scope,
          previousProjects,
          cursorHistory,
          cursor
        ),
        current.discovery,
        previousScope !== undefined &&
          sameCredentialRequestScope(previousScope, scope)
      ) as Extract<ProjectDiscoveryState, { status: "running" }>;
      const attempt = Object.freeze({ kind: admitted.kind, running });
      return {
        state: Object.freeze({ ...current, discovery: running }),
        result: attempt
      };
    });
    return started;
  };

  const ownsRead = (attempt: ProjectDirectoryReadAttempt) => {
    const current = state.read();
    return current.discovery === attempt.running;
  };

  const completeRead = (
    attempt: ProjectDirectoryReadAttempt,
    result:
      | Extract<ProjectListResult, { status: "success" }>
      | DiscoveryAttemptFailure,
    options: Readonly<{ allowAutomaticSelectionChange: boolean }>
  ) => {
    const settled = revise<ProjectDirectoryReadSettlement>((current) => {
      if (current.discovery !== attempt.running) return { state: current };
      const running = attempt.running;
      const scope = scopeFromRunningProjectDiscovery(running);
      const update = projectDiscoveryUpdateFromResult(
        result,
        scope,
        running.projects,
        running.cursorHistory,
        running.loadingCursor
      );
      const discovery = settleRefreshRecency(
        update.state,
        running,
        update.state.status === "success" && attempt.kind === "refresh",
        now
      );
      let selection = current.selection;
      if (
        options.allowAutomaticSelectionChange &&
        discovery.status === "success"
      ) {
        const sole = soleProject(discovery);
        if (selection === undefined && sole !== undefined) {
          selection = projectSelectionTarget(discovery, sole);
        } else if (selection !== undefined) {
          const selected = selection;
          const missing =
            discovery.nextCursor === null &&
            sameCredentialRequestScope(selected.scope, scope) &&
            selected.selection !== null &&
            !discovery.projects.some((project) =>
              project.projectRef === selected.selection
            );
          if (missing) selection = projectSelectionTarget(discovery, null);
        }
      }
      return {
        state: Object.freeze({
          discovery,
          selection
        }),
        result: Object.freeze({
          rejection: update.rejection,
          selection: selectionChange(current.selection, selection)
        })
      };
    });
    return settled;
  };

  const select = (
    currentScope: CredentialRequestScope,
    candidate: ProjectSelectionTarget
  ) => revise<ProjectDirectorySelectionChange>((current) => {
    const admitted = admitProjectSelection(
      current.discovery,
      currentScope,
      candidate
    );
    if (
      admitted === undefined ||
      sameSelection(current.selection, admitted)
    ) return { state: current };
    return {
      state: Object.freeze({
        discovery: current.discovery,
        selection: admitted
      }),
      result: selectionChange(current.selection, admitted)
    };
  });

  const selectRef = (
    currentScope: CredentialRequestScope,
    projectRef: ProjectRef | null
  ) => revise<ProjectDirectorySelectionChange>((current) => {
    const candidate = projectSelectionTarget(current.discovery, projectRef);
    if (
      candidate === undefined ||
      !sameCredentialRequestScope(candidate.scope, currentScope) ||
      sameSelection(current.selection, candidate)
    ) return { state: current };
    return {
      state: Object.freeze({
        discovery: current.discovery,
        selection: candidate
      }),
      result: selectionChange(current.selection, candidate)
    };
  });

  const reset = () => {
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
    selectRef,
    reset
  });
}
