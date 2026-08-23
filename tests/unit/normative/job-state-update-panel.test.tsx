// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { JobStateUpdatePanel } from "../../../src/features/workspace/JobStateUpdatePanel";
import { jobStateUpdatePanelModel } from "../../../src/features/workspace/job-state-update-panel-model";
import type { SelectedJob } from "../../../src/features/workspace/selected-job-state";
import type { JobStateUpdateState } from "../../../src/features/workspace/job-state-update-workflow";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import { jobSnapshot } from "../helpers/job-snapshot";
import { principalRef, projectRef } from "../helpers/public-api-refs";

const scope = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:submitter"),
  projectRef: projectRef("project:alpha")
};

function selected(state: "open" | "closed" | "cancelled"): SelectedJob {
  const candidate = selectJobSnapshot(
    scope,
    jobSnapshot({ state })
  );
  if (candidate === undefined) throw new Error("Selected Job fixture must be valid.");
  return candidate;
}

function actions() {
  return {
    onUpdate: vi.fn(),
    onRefresh: vi.fn(),
    onCancelPreparation: vi.fn(),
    onStopWaiting: vi.fn(),
    onDiscard: vi.fn()
  };
}

function panelProps(
  state: JobStateUpdateState,
  selectedJob: SelectedJob,
  panelActions: ReturnType<typeof actions>
) {
  return {
    model: jobStateUpdatePanelModel(state, selectedJob),
    actions: panelActions,
    manualReadStatus: "ready" as const
  };
}

describe("JobStateUpdatePanel", () => {
  it("offers only the reversible action admitted by the current Job", async () => {
    const user = userEvent.setup();
    const ports = actions();
    const current = selected("open");
    const { rerender } = render(
      <JobStateUpdatePanel {...panelProps({ status: "idle" }, current, ports)} />
    );
    await user.click(screen.getByRole("button", { name: "Close Job" }));
    expect(ports.onUpdate).toHaveBeenCalledWith(current);

    rerender(<JobStateUpdatePanel {...panelProps(
      { status: "idle" },
      selected("closed"),
      ports
    )} />);
    expect(screen.getByRole("button", { name: "Reopen Job" })).toBeTruthy();

    rerender(<JobStateUpdatePanel {...panelProps(
      { status: "idle" },
      selected("cancelled"),
      ports
    )} />);
    expect(screen.queryByRole("button", { name: /Job$/ })).toBeNull();
  });

  it("requires an authoritative refresh before an uncertain update can be retried", async () => {
    const user = userEvent.setup();
    const ports = actions();
    const current = selected("open");
    const scope = { ...current.target.scope, jobRef: current.target.selection };
    const unconfirmed: JobStateUpdateState = {
      status: "unconfirmed",
      scope,
      expectedJob: current.snapshot,
      message: "The close outcome is not confirmed."
    };
    const { rerender } = render(
      <JobStateUpdatePanel
        {...panelProps(unconfirmed, current, ports)}
        manualReadStatus="automatic-loading"
      />
    );
    expect(screen.queryByRole("button", { name: "Close Job" })).toBeNull();
    const refresh = screen.getByRole<HTMLButtonElement>("button", {
      name: "Refresh Job"
    });
    expect(refresh.disabled).toBe(true);
    expect(refresh.getAttribute("aria-busy")).toBe("true");
    rerender(
      <JobStateUpdatePanel {...panelProps(unconfirmed, current, ports)} />
    );
    await user.click(screen.getByRole("button", { name: "Refresh Job" }));
    expect(ports.onRefresh).toHaveBeenCalledWith(current);

    rerender(<JobStateUpdatePanel {...panelProps(
      { status: "idle" },
      current,
      ports
    )} />);
    await user.click(screen.getByRole("button", { name: "Close Job" }));
    expect(ports.onUpdate).toHaveBeenCalledWith(current);
  });

  it("does not offer recovery against the same Job reference at another origin", () => {
    const current = selected("open");
    const state: JobStateUpdateState = {
      status: "unconfirmed",
      scope: { ...current.target.scope, jobRef: current.target.selection },
      expectedJob: current.snapshot,
      message: "The close outcome is not confirmed."
    };
    const otherOrigin = {
      ...current,
      target: {
        ...current.target,
        scope: {
          ...current.target.scope,
          apiOrigin: "https://other.example.test"
        }
      }
    };

    const view = render(
      <JobStateUpdatePanel
        {...panelProps(state, otherOrigin, actions())}
      />
    );

    expect(within(view.container).queryByRole("button", { name: "Refresh Job" }))
      .toBeNull();
    expect(within(view.container).queryByRole("button", { name: "Close Job" }))
      .toBeNull();
    expect(within(view.container).queryByRole("button", {
      name: "Discard state-update recovery"
    })).toBeNull();
    expect(within(view.container).queryByRole("alert")).toBeNull();
  });
});
