import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { ProjectRef } from "../../api/project-ref";
import {
  analysisKindPageTarget,
  type AnalysisKindDiscoveryState
} from "./analysis-kind-discovery-state";
import type { DiscoveryFailure } from "./discovery-failure";
import {
  projectPageTarget,
  type ProjectDiscoveryState
} from "./project-discovery-state";

export type ProjectDirectoryOptionView = Readonly<{
  projectRef: ProjectRef;
  label: string;
}>;

type ProjectDirectoryHeaderView = Readonly<{
  lastRefreshedAt: string | null;
  action: Readonly<{
    label: "Load projects" | "Refresh projects";
    state: "ready" | "disabled" | "busy";
  }>;
}>;

type ContinuationActionView =
  | Readonly<{ state: "ready" | "disabled" | "busy" }>
  | null;

type RetryActionView = Readonly<{
  state: "ready" | "disabled";
}> | null;

type ProjectDirectoryPopulatedView = Readonly<{
  kind: "populated";
  selectedProjectRef: ProjectRef | null;
  options: readonly ProjectDirectoryOptionView[];
  selectionDisabled: boolean;
  retainedFailure: Readonly<{
    message: string;
    retry: RetryActionView;
  }> | null;
  continuation: ContinuationActionView;
}>;

export type ProjectDirectoryView = ProjectDirectoryHeaderView & (
  | Readonly<{ kind: "idle" }>
  | Readonly<{ kind: "loading"; message: "Loading projects." }>
  | Readonly<{
      kind: "empty";
      message: "No projects are available for this credential.";
    }>
  | Readonly<{ kind: "failure"; message: string }>
  | ProjectDirectoryPopulatedView
);

export type AnalysisKindDirectoryOptionView = Readonly<{
  analysisKindRef: AnalysisKindRef;
  label: string;
}>;

export type AnalysisKindDirectoryView = Readonly<{
  lastRefreshedAt: string | null;
}> & (
  | Readonly<{
      kind: "idle";
      actionDisabled: boolean;
    }>
  | Readonly<{
      kind: "loading";
      message: "Loading analysis kinds.";
    }>
  | Readonly<{
      kind: "empty";
      message: "No analysis kinds are available for this project.";
      actionDisabled: boolean;
    }>
  | Readonly<{
      kind: "failure";
      message: string;
      actionDisabled: boolean;
    }>
  | Readonly<{
      kind: "populated";
      selectedAnalysisKindRef: AnalysisKindRef | null;
      options: readonly AnalysisKindDirectoryOptionView[];
      selectionDisabled: boolean;
      retainedFailure: Readonly<{
        message: string;
        retryAction: "refresh" | "continue";
        retryState: "ready" | "disabled";
      }> | null;
      continuation: ContinuationActionView;
    }>
);

export type ProjectScopePanelModel =
  | Readonly<{
      mode: "frozen-recovery";
      projectRef: ProjectRef;
    }>
  | Readonly<{
      mode: "interactive";
      projects: ProjectDirectoryView;
      analysisKinds: AnalysisKindDirectoryView | null;
    }>;

export type ProjectScopePanelModelInput = Readonly<{
  projectDiscovery: ProjectDiscoveryState;
  analysisKindDiscovery: AnalysisKindDiscoveryState;
  selectedProjectRef: ProjectRef | null;
  selectedAnalysisKindRef: AnalysisKindRef | null;
  projectSelectionLocked: boolean;
  analysisKindSelectionDisabled: boolean;
  frozenRecoveryProjectRef: ProjectRef | null;
}>;

function discoveryMessage(state: DiscoveryFailure, fallback: string): string {
  if ("title" in state) {
    return `${fallback} (${state.httpStatus}): ${state.title}`;
  }
  if (state.status === "response-too-large") {
    return `${state.message} (${state.httpStatus})`;
  }
  return state.message;
}

function projectOptions(
  state: ProjectDiscoveryState,
  selectedProjectRef: ProjectRef | null
): readonly ProjectDirectoryOptionView[] {
  const projects = state.status === "idle" ? [] : state.projects;
  const refs = selectedProjectRef !== null &&
      !projects.some((project) => project.projectRef === selectedProjectRef) &&
      state.status === "success" &&
      state.nextCursor !== null
    ? [...projects.map((project) => project.projectRef), selectedProjectRef]
    : projects.map((project) => project.projectRef);
  return Object.freeze(refs.map((projectRef) => Object.freeze({
    projectRef,
    label: projectRef
  })));
}

function projectDirectoryView(
  state: ProjectDiscoveryState,
  selectedProjectRef: ProjectRef | null,
  disabled: boolean
): ProjectDirectoryView {
  const header = Object.freeze({
    lastRefreshedAt: state.status === "idle"
      ? null
      : state.lastRefreshedAt ?? null,
    action: Object.freeze({
      label: state.status === "idle" ? "Load projects" : "Refresh projects",
      state: state.status === "running" && state.loadingCursor === undefined
        ? "busy" as const
        : disabled || state.status === "running"
          ? "disabled" as const
          : "ready" as const
    })
  });
  const projects = state.status === "idle" ? [] : state.projects;
  if (state.status === "idle") return Object.freeze({ ...header, kind: "idle" });
  if (state.status !== "success" && state.status !== "running" && projects.length === 0) {
    return Object.freeze({
      ...header,
      kind: "failure",
      message: discoveryMessage(state, "Project discovery failed")
    });
  }
  if (state.status === "running" && projects.length === 0) {
    return Object.freeze({ ...header, kind: "loading", message: "Loading projects." });
  }
  if (state.status === "success" && projects.length === 0) {
    return Object.freeze({
      ...header,
      kind: "empty",
      message: "No projects are available for this credential."
    });
  }
  const page = projectPageTarget(state);
  const retainedFailure = state.status !== "success" && state.status !== "running"
    ? Object.freeze({
        message: discoveryMessage(state, "Project discovery failed"),
        retry: page === undefined
          ? null
          : Object.freeze({
              state: disabled ? "disabled" as const : "ready" as const
            })
      })
    : null;
  const continuation: ContinuationActionView = state.status === "running" &&
      state.loadingCursor !== undefined
    ? Object.freeze({ state: "busy" })
    : page === undefined
      ? null
      : Object.freeze({ state: disabled ? "disabled" : "ready" });
  return Object.freeze({
    ...header,
    kind: "populated",
    selectedProjectRef,
    options: projectOptions(state, selectedProjectRef),
    selectionDisabled: disabled,
    retainedFailure,
    continuation
  });
}

function analysisKindOptions(
  state: AnalysisKindDiscoveryState,
  selectedAnalysisKindRef: AnalysisKindRef | null
): readonly AnalysisKindDirectoryOptionView[] {
  const kinds = state.status === "idle" ? [] : state.analysisKinds;
  const items = selectedAnalysisKindRef !== null &&
      !kinds.some((kind) => kind.analysisKindRef === selectedAnalysisKindRef) &&
      state.status === "success" &&
      state.nextCursor !== null
    ? [...kinds.map((kind) => ({ ref: kind.analysisKindRef, name: kind.name })), {
        ref: selectedAnalysisKindRef,
        name: selectedAnalysisKindRef
      }]
    : kinds.map((kind) => ({ ref: kind.analysisKindRef, name: kind.name }));
  return Object.freeze(items.map(({ ref, name }) => Object.freeze({
    analysisKindRef: ref,
    label: `${name} (${ref})`
  })));
}

function analysisKindDirectoryView(
  state: AnalysisKindDiscoveryState,
  selectedAnalysisKindRef: AnalysisKindRef | null,
  disabled: boolean
): AnalysisKindDirectoryView {
  const lastRefreshedAt = state.status === "idle"
    ? null
    : state.lastRefreshedAt ?? null;
  const kinds = state.status === "idle" ? [] : state.analysisKinds;
  if (state.status === "idle") {
    return Object.freeze({
      lastRefreshedAt,
      kind: "idle",
      actionDisabled: disabled
    });
  }
  if (state.status !== "success" && state.status !== "running" && kinds.length === 0) {
    return Object.freeze({
      lastRefreshedAt,
      kind: "failure",
      message: discoveryMessage(state, "Analysis-kind discovery failed"),
      actionDisabled: disabled
    });
  }
  if (state.status === "running" && kinds.length === 0) {
    return Object.freeze({
      lastRefreshedAt,
      kind: "loading",
      message: "Loading analysis kinds."
    });
  }
  if (state.status === "success" && kinds.length === 0) {
    return Object.freeze({
      lastRefreshedAt,
      kind: "empty",
      message: "No analysis kinds are available for this project.",
      actionDisabled: disabled
    });
  }
  const page = analysisKindPageTarget(state);
  const retainedFailure = state.status !== "success" && state.status !== "running"
    ? Object.freeze({
        message: discoveryMessage(state, "Analysis-kind discovery failed"),
        retryAction: page === undefined ? "refresh" as const : "continue" as const,
        retryState: disabled ? "disabled" as const : "ready" as const
      })
    : null;
  const continuation: ContinuationActionView = state.status === "running" &&
      state.loadingCursor !== undefined
    ? Object.freeze({ state: "busy" })
    : page?.cursor === undefined
      ? null
      : Object.freeze({ state: disabled ? "disabled" : "ready" });
  return Object.freeze({
    lastRefreshedAt,
    kind: "populated",
    selectedAnalysisKindRef,
    options: analysisKindOptions(state, selectedAnalysisKindRef),
    selectionDisabled: disabled,
    retainedFailure,
    continuation
  });
}

export function projectScopePanelModel(
  input: ProjectScopePanelModelInput
): ProjectScopePanelModel {
  if (input.frozenRecoveryProjectRef !== null) {
    return Object.freeze({
      mode: "frozen-recovery",
      projectRef: input.frozenRecoveryProjectRef
    });
  }
  return Object.freeze({
    mode: "interactive",
    projects: projectDirectoryView(
      input.projectDiscovery,
      input.selectedProjectRef,
      input.projectSelectionLocked
    ),
    analysisKinds: input.selectedProjectRef === null
      ? null
      : analysisKindDirectoryView(
          input.analysisKindDiscovery,
          input.selectedAnalysisKindRef,
          input.analysisKindSelectionDisabled
        )
  });
}
