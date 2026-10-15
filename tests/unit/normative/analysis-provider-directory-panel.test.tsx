// @vitest-environment jsdom
import { refreshResource } from "../helpers/refreshable-resource";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AnalysisProviderDirectoryPanel as DetachedAnalysisProviderDirectoryPanel,
  type AnalysisProviderDirectoryPanelActions
} from "../../../src/features/workspace/AnalysisProviderDirectoryPanel";
import type { AnalysisProviderDirectoryPanelModel } from "../../../src/features/workspace/analysis-provider-directory-panel-model";
import {
  analysisKindRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";

function AnalysisProviderDirectoryPanel(props: { model: AnalysisProviderDirectoryPanelModel; actions: AnalysisProviderDirectoryPanelActions }) {
  return <DetachedAnalysisProviderDirectoryPanel {...props} refreshResource={refreshResource(props.actions.onRefresh)} />;
}

const PROJECT = projectRef("project:alpha");
const KIND = analysisKindRef("predict");

function actions(
  overrides: Partial<AnalysisProviderDirectoryPanelActions> = {}
): AnalysisProviderDirectoryPanelActions {
  return {
    onRefresh: vi.fn(),
    onContinue: vi.fn(),
    ...overrides
  };
}

function model(
  changes: Partial<AnalysisProviderDirectoryPanelModel> = {}
): AnalysisProviderDirectoryPanelModel {
  return {
    context: { kind: "available", projectRef: PROJECT, analysisKindRef: KIND },
    lastRefreshedAt: null,
    action: { state: "ready" },
    body: { kind: "current", failureMessage: null, providers: [], continuationAvailable: false },
    ...changes
  };
}

afterEach(cleanup);

describe("AnalysisProviderDirectoryPanel", () => {
  it("shows when the current provider directory was refreshed", () => {
    render(<AnalysisProviderDirectoryPanel
      model={model({ lastRefreshedAt: "2026-08-08T09:00:00Z" })}
      actions={actions()}
    />);

    expect(screen.getByText(/Last refreshed/).querySelector("time")
      ?.getAttribute("datetime")).toBe("2026-08-08T09:00:00Z");
  });

  it("renders unavailable context and disables loading", () => {
    render(<AnalysisProviderDirectoryPanel
      model={model({
        context: {
          kind: "unavailable",
          message: "Choose a project and Analysis kind before loading providers."
        },
        action: { state: "disabled" },
        body: { kind: "hidden" }
      })}
      actions={actions()}
    />);
    expect(screen.getByText(
      "Choose a project and Analysis kind before loading providers."
    )).toBeTruthy();
    const refresh = screen.getByRole("button", {
      name: "Refresh providers"
    });
    expect(refresh.getAttribute("title")).toContain(refresh.getAttribute("aria-label"));
    expect((refresh as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps refresh clickable while the current read is busy", async () => {
    const onRefresh = vi.fn();
    render(<AnalysisProviderDirectoryPanel
      model={model({
        action: { state: "busy" }
      })}
      actions={actions({ onRefresh })}
    />);
    const button = screen.getByRole("button", { name: "Refresh providers" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(button.getAttribute("aria-busy")).toBe("true");
    await userEvent.click(button);
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("renders detached provider facts and failures", () => {
    render(<AnalysisProviderDirectoryPanel
      model={model({
        body: {
          kind: "current",
          failureMessage: "Provider discovery failed (503): Unavailable",
          providers: [{
            providerRef: providerRef("provider:one"),
            providerLabel: "Provider One (provider:one) -- Primary provider",
            offeringDescription: "Prediction service",
            lastHelloAt: "2026-08-02T12:00:00Z"
          }],
          continuationAvailable: false
        }
      })}
      actions={actions()}
    />);
    expect(screen.getByRole("alert").textContent).toBe(
      "Provider discovery failed (503): Unavailable"
    );
    expect(screen.getByText(
      "Provider One (provider:one) -- Primary provider"
    )).toBeTruthy();
    expect(screen.getByText("Prediction service")).toBeTruthy();
  });

  it("routes continuation independently of refresh", async () => {
    const onRefresh = vi.fn();
    const onContinue = vi.fn();
    render(<AnalysisProviderDirectoryPanel
      model={model({
        body: {
          kind: "current",
          failureMessage: null,
          providers: [],
          continuationAvailable: true
        }
      })}
      actions={actions({ onRefresh, onContinue })}
    />);
    await userEvent.click(screen.getByRole("button", {
      name: "Refresh providers"
    }));
    await userEvent.click(screen.getByRole("button", {
      name: "Load more providers"
    }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});
