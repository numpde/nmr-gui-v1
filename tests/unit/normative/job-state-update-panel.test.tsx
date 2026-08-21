// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { JobStateUpdatePanel } from "../../../src/features/workspace/JobStateUpdatePanel";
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

describe("JobStateUpdatePanel", () => {
  it("offers only the reversible action admitted by the current Job", async () => {
    const user = userEvent.setup();
    const ports = actions();
    const current = selected("open");
    const { rerender } = render(
      <JobStateUpdatePanel state={{ status: "idle" }} selectedJob={current} actions={ports} />
    );
    await user.click(screen.getByRole("button", { name: "Close Job" }));
    expect(ports.onUpdate).toHaveBeenCalledWith(current, "closed");

    rerender(<JobStateUpdatePanel state={{ status: "idle" }} selectedJob={selected("closed")} actions={ports} />);
    expect(screen.getByRole("button", { name: "Reopen Job" })).toBeTruthy();

    rerender(<JobStateUpdatePanel state={{ status: "idle" }} selectedJob={selected("cancelled")} actions={ports} />);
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
      desiredState: "closed",
      message: "The close outcome is not confirmed."
    };
    const { rerender } = render(
      <JobStateUpdatePanel state={unconfirmed} selectedJob={current} actions={ports} />
    );
    expect(screen.queryByRole("button", { name: "Close Job" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Refresh Job" }));
    expect(ports.onRefresh).toHaveBeenCalledWith(current);

    rerender(<JobStateUpdatePanel state={{ status: "idle" }} selectedJob={current} actions={ports} />);
    await user.click(screen.getByRole("button", { name: "Close Job" }));
    expect(ports.onUpdate).toHaveBeenCalledWith(current, "closed");
  });

  it("does not offer recovery against the same Job reference at another origin", () => {
    const current = selected("open");
    const state: JobStateUpdateState = {
      status: "unconfirmed",
      scope: { ...current.target.scope, jobRef: current.target.selection },
      expectedJob: current.snapshot,
      desiredState: "closed",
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
        state={state}
        selectedJob={otherOrigin}
        actions={actions()}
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
