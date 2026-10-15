// @vitest-environment jsdom
import { refreshResource } from "../helpers/refreshable-resource";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ProjectScopePanel as DetachedProjectScopePanel,
  type ProjectScopePanelActions
} from "../../../src/features/workspace/ProjectScopePanel";
import type { ProjectScopePanelModel } from "../../../src/features/workspace/project-scope-panel-model";
import { analysisKindRef, projectRef } from "../helpers/public-api-refs";

function ProjectScopePanel(props: { model: ProjectScopePanelModel; actions: ProjectScopePanelActions }) {
  return <DetachedProjectScopePanel {...props}
    refreshProjects={refreshResource(props.actions.onRefreshProjects)}
    refreshKinds={refreshResource(props.actions.onRefreshAnalysisKinds)} />;
}

const PROJECT = projectRef("project:alpha");
const KIND = analysisKindRef("predict");

function actions(
  overrides: Partial<ProjectScopePanelActions> = {}
): ProjectScopePanelActions {
  return {
    onRefreshProjects: vi.fn(),
    onContinueProjects: vi.fn(),
    onSelectProject: vi.fn(),
    onRefreshAnalysisKinds: vi.fn(),
    onContinueAnalysisKinds: vi.fn(),
    onSelectAnalysisKind: vi.fn(),
    ...overrides
  };
}

function interactiveModel(): ProjectScopePanelModel {
  return {
    mode: "interactive",
    projects: {
      kind: "populated",
      lastRefreshedAt: null,
      action: { state: "ready" },
      selectedProjectRef: PROJECT,
      options: [{ projectRef: PROJECT, label: PROJECT }],
      selectionDisabled: false,
      retainedFailure: null,
      continuation: { state: "ready" }
    },
    analysisKinds: {
      kind: "populated",
      lastRefreshedAt: null,
      selectedAnalysisKindRef: KIND,
      options: [{ analysisKindRef: KIND, label: `Prediction (${KIND})` }],
      selectionDisabled: false,
      retainedFailure: null,
      continuation: { state: "ready" }
    }
  };
}

afterEach(cleanup);

describe("ProjectScopePanel", () => {
  it("shows independent Project and Analysis-kind refresh times", () => {
    const base = interactiveModel();
    if (base.mode !== "interactive" || base.analysisKinds === null) {
      throw new Error("Interactive Project test model must expose analysis kinds.");
    }
    const model: ProjectScopePanelModel = {
      ...base,
      projects: {
        ...base.projects,
        lastRefreshedAt: "2026-08-08T09:00:00Z"
      },
      analysisKinds: {
        ...base.analysisKinds,
        lastRefreshedAt: "2026-08-08T09:01:00Z"
      }
    };

    render(<ProjectScopePanel model={model} actions={actions()} />);

    const panel = screen.getByRole("region", { name: "Project scope" });
    expect(Array.from(panel.querySelectorAll("time"), (time) =>
      time.getAttribute("datetime"))).toEqual([
      "2026-08-08T09:00:00Z",
      "2026-08-08T09:01:00Z"
    ]);
    expect(screen.getByText(/Analysis kinds last refreshed/)).toBeTruthy();
  });

  it("renders frozen recovery without interactive commands", () => {
    render(<ProjectScopePanel
      model={{ mode: "frozen-recovery", projectRef: PROJECT }}
      actions={actions()}
    />);
    const panel = screen.getByRole("region", { name: "Project scope" });
    expect(within(panel).getByText(
      "The unconfirmed submission keeps its original project while workspace scope is reset."
    )).toBeTruthy();
    expect(within(panel).getByText(PROJECT)).toBeTruthy();
    expect(within(panel).queryByRole("button")).toBeNull();
  });

  it("routes refresh and continuation commands exactly", async () => {
    const onRefreshProjects = vi.fn();
    const onContinueProjects = vi.fn();
    const onContinueAnalysisKinds = vi.fn();
    render(<ProjectScopePanel
      model={interactiveModel()}
      actions={actions({
        onRefreshProjects,
        onContinueProjects,
        onContinueAnalysisKinds
      })}
    />);
    const user = userEvent.setup();
    const refresh = screen.getByRole("button", { name: "Refresh projects" });
    expect(refresh.getAttribute("title")).toContain(refresh.getAttribute("aria-label"));
    await user.click(refresh);
    await user.click(screen.getByRole("button", { name: "Load more projects" }));
    await user.click(screen.getByRole("button", { name: "Load more analysis kinds" }));
    expect(onRefreshProjects).toHaveBeenCalledTimes(1);
    expect(onContinueProjects).toHaveBeenCalledTimes(1);
    expect(onContinueAnalysisKinds).toHaveBeenCalledTimes(1);
  });

  it("maps DOM selections through known branded options", () => {
    const onSelectProject = vi.fn();
    const onSelectAnalysisKind = vi.fn();
    render(<ProjectScopePanel
      model={interactiveModel()}
      actions={actions({ onSelectProject, onSelectAnalysisKind })}
    />);
    fireEvent.change(screen.getByLabelText("Project"), {
      target: { value: "" }
    });
    fireEvent.change(screen.getByLabelText("Project"), {
      target: { value: PROJECT }
    });
    fireEvent.change(screen.getByLabelText("Analysis kind"), {
      target: { value: "" }
    });
    fireEvent.change(screen.getByLabelText("Analysis kind"), {
      target: { value: KIND }
    });
    expect(onSelectProject.mock.calls).toEqual([[null], [PROJECT]]);
    expect(onSelectAnalysisKind.mock.calls).toEqual([[null], [KIND]]);
  });

  it("ignores DOM values absent from detached options", () => {
    const onSelectProject = vi.fn();
    const unknown = document.createElement("option");
    unknown.value = "project:unknown";
    render(<ProjectScopePanel
      model={interactiveModel()}
      actions={actions({ onSelectProject })}
    />);
    const rendered = screen.getByLabelText("Project");
    rendered.append(unknown);
    fireEvent.change(rendered, { target: { value: unknown.value } });
    expect(onSelectProject).not.toHaveBeenCalled();
  });

  it("preserves retained retry routing, disabled state, busy state, and roles", async () => {
    const onContinueProjects = vi.fn();
    const onRefreshAnalysisKinds = vi.fn();
    const model: ProjectScopePanelModel = {
      mode: "interactive",
      projects: {
        kind: "populated",
        lastRefreshedAt: null,
        action: { state: "disabled" },
        selectedProjectRef: PROJECT,
        options: [{ projectRef: PROJECT, label: PROJECT }],
        selectionDisabled: true,
        retainedFailure: {
          message: "Project discovery failed (503): Unavailable",
          retry: { state: "ready" }
        },
        continuation: { state: "ready" }
      },
      analysisKinds: {
        kind: "populated",
        lastRefreshedAt: null,
        selectedAnalysisKindRef: KIND,
        options: [{ analysisKindRef: KIND, label: `Prediction (${KIND})` }],
        selectionDisabled: false,
        retainedFailure: {
          message: "Analysis-kind discovery failed (503): Unavailable",
          retryAction: "refresh",
          retryState: "ready"
        },
        continuation: { state: "busy" }
      }
    };
    render(<ProjectScopePanel
      model={model}
      actions={actions({ onContinueProjects, onRefreshAnalysisKinds })}
    />);
    expect((screen.getByRole("button", {
      name: "Refresh projects"
    }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText("Project") as HTMLSelectElement).disabled)
      .toBe(true);
    expect(screen.getByRole("button", {
      name: "Load more analysis kinds"
    }).getAttribute("aria-busy")).toBe("true");
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
      "Project discovery failed (503): Unavailable",
      "Analysis-kind discovery failed (503): Unavailable"
    ]);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Retry project page" }));
    await user.click(screen.getByRole("button", { name: "Retry analysis kinds" }));
    expect(onContinueProjects).toHaveBeenCalledTimes(1);
    expect(onRefreshAnalysisKinds).toHaveBeenCalledTimes(1);
  });
});
