// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import {
  JobCancellationPanel,
  type JobCancellationPanelActions
} from "../../../src/features/workspace/JobCancellationPanel";
import type { JobCancellationPanelModel } from "../../../src/features/workspace/job-cancellation-panel-model";
import { principalRef } from "../helpers/public-api-refs";

const JOB = requireJobRef("test Job", "job:one");

function actions(): JobCancellationPanelActions {
  return {
    onBegin: vi.fn(),
    onKeep: vi.fn(() => true),
    onConfirm: vi.fn(),
    onRetry: vi.fn(),
    onCancelPreparation: vi.fn(() => true),
    onStopWaiting: vi.fn(),
    onPauseRecovery: vi.fn(),
    onAcceptObservedCancellation: vi.fn(() => true),
    onResumeRecovery: vi.fn(),
    onDiscardRecovery: vi.fn(() => true)
  };
}

function model(
  cancellation: JobCancellationPanelModel["cancellation"],
  selectedAction: JobCancellationPanelModel["selectedAction"] = { kind: "empty" }
): JobCancellationPanelModel {
  return { selectedAction, cancellation };
}

afterEach(cleanup);

describe("JobCancellationPanel", () => {
  it("renders selected action states and routes begin", async () => {
    const bound = actions();
    const user = userEvent.setup();
    const { rerender } = render(<JobCancellationPanel
      model={model({ kind: "idle" }, { kind: "begin" })}
      actions={bound}
    />);
    await user.click(screen.getByRole("button", { name: "Cancel Job" }));
    expect(bound.onBegin).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model(
      { kind: "idle" },
      { kind: "blocked-by-attempt", relatedJobRef: JOB }
    )} actions={bound} />);
    expect(screen.getByRole("status").textContent).toContain(JOB);
  });

  it("routes confirmation, preparation, and running actions", async () => {
    const bound = actions();
    const user = userEvent.setup();
    const { rerender } = render(<JobCancellationPanel model={model({
      kind: "confirming",
      jobRef: JOB,
      confirmationAllowed: false
    })} actions={bound} />);
    expect((screen.getByRole("button", {
      name: `Confirm cancellation for ${JOB}`
    }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/Choose Keep Job.*refresh Jobs/);
    const consequences = screen.getByText(/No new runs can be added to this Job/);
    expect(consequences.textContent).toContain("Existing runs may continue and send updates.");
    expect(consequences.textContent).toContain("Cancellation does not delete existing results.");
    await user.click(screen.getByRole("button", { name: "Keep Job" }));
    expect(bound.onKeep).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model({
      kind: "confirming",
      jobRef: JOB,
      confirmationAllowed: true
    })} actions={bound} />);
    expect(screen.queryByText(/Choose Keep Job to leave this confirmation/)).toBeNull();
    await user.click(screen.getByRole("button", {
      name: `Confirm cancellation for ${JOB}`
    }));
    expect(bound.onConfirm).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model({
      kind: "preparing",
      message: `Preparing retry for ${JOB}.`,
      cancelLabel: "Cancel retry preparation"
    })} actions={bound} />);
    await user.click(screen.getByRole("button", { name: "Cancel retry preparation" }));
    expect(bound.onCancelPreparation).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model({
      kind: "running",
      message: "Cancelling job."
    })} actions={bound} />);
    await user.click(screen.getByRole("button", { name: "Stop waiting" }));
    expect(bound.onStopWaiting).toHaveBeenCalledOnce();
  });

  it("routes ordinary and observed-cancellation recovery", async () => {
    const bound = actions();
    const user = userEvent.setup();
    const { rerender } = render(<JobCancellationPanel model={model({
      kind: "unconfirmed",
      message: "Unknown.",
      retry: {
        kind: "blocked",
        label: "Retry same cancellation",
        reason: { kind: "credential-import" }
      },
      secondary: { kind: "pause" }
    })} actions={bound} />);
    expect(screen.getByText(
      "Finish or cancel adding the user before retrying."
    )).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Pause cancellation recovery" }));
    expect(bound.onPauseRecovery).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model({
      kind: "unconfirmed",
      message: "The Job is already cancelled.",
      retry: { kind: "ready", label: "Retry same cancellation" },
      secondary: {
        kind: "accept-observed",
        help: "The Job remains cancelled."
      }
    })} actions={bound} />);
    await user.click(screen.getByRole("button", { name: "Retry same cancellation" }));
    await user.click(screen.getByRole("button", { name: "Accept observed cancellation" }));
    expect(bound.onRetry).toHaveBeenCalledOnce();
    expect(bound.onAcceptObservedCancellation).toHaveBeenCalledOnce();
  });

  it("renders the authoritative cancellation response and stopped recovery actions", async () => {
    const bound = actions();
    const user = userEvent.setup();
    const { rerender } = render(<JobCancellationPanel model={model({
      kind: "committed",
      jobRef: JOB,
      state: "Cancelled",
      httpStatus: 200
    })} actions={bound} />);
    expect(screen.getByText(JOB)).toBeTruthy();
    expect(screen.getByText("Cancelled")).toBeTruthy();
    expect(screen.getByText("200")).toBeTruthy();

    rerender(<JobCancellationPanel model={model({
      kind: "not-tracked",
      message: "Paused.",
      resume: {
        kind: "blocked",
        restoreApiOrigin: "https://api.example.test",
        restoreActorRef: principalRef("principal:owner"),
        addingUser: false
      }
    })} actions={bound} />);
    expect((screen.getByRole("button", {
      name: "Resume cancellation recovery"
    }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: "Discard cancellation recovery" }));
    expect(bound.onDiscardRecovery).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model({
      kind: "not-tracked",
      message: "Paused.",
      resume: { kind: "ready" }
    })} actions={bound} />);
    await user.click(screen.getByRole("button", { name: "Resume cancellation recovery" }));
    expect(bound.onResumeRecovery).toHaveBeenCalledOnce();
  });

  it("preserves focus ownership across cancellation transitions", () => {
    const bound = actions();
    const { rerender } = render(<JobCancellationPanel
      model={model({ kind: "idle" }, { kind: "begin" })}
      actions={bound}
    />);
    const cancel = screen.getByRole("button", { name: "Cancel Job" });
    cancel.focus();
    rerender(<JobCancellationPanel model={model({
      kind: "confirming",
      jobRef: JOB,
      confirmationAllowed: true
    })} actions={bound} />);
    expect(document.activeElement).toBe(screen.getByRole("button", {
      name: `Confirm cancellation for ${JOB}`
    }));

    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    rerender(<JobCancellationPanel model={model({
      kind: "running",
      message: "Cancelling job."
    })} actions={bound} />);
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it("does not apply focus effects for rejected stale actions", async () => {
    const bound: JobCancellationPanelActions = {
      ...actions(),
      onKeep: vi.fn(() => false),
      onCancelPreparation: vi.fn(() => false),
      onAcceptObservedCancellation: vi.fn(() => false),
      onDiscardRecovery: vi.fn(() => false)
    };
    const user = userEvent.setup();
    const { rerender } = render(<JobCancellationPanel model={model({
      kind: "confirming",
      jobRef: JOB,
      confirmationAllowed: true
    })} actions={bound} />);
    await user.click(screen.getByRole("button", { name: "Keep Job" }));
    rerender(<JobCancellationPanel model={model({ kind: "idle" }, { kind: "begin" })} actions={bound} />);
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "Cancel Job" }));

    rerender(<JobCancellationPanel model={model({
      kind: "unconfirmed",
      message: "Observed cancelled.",
      retry: { kind: "ready", label: "Retry same cancellation" },
      secondary: { kind: "accept-observed", help: "Job remains cancelled." }
    })} actions={bound} />);
    const accept = screen.getByRole("button", { name: "Accept observed cancellation" });
    await user.click(accept);
    expect(document.activeElement).toBe(accept);
  });
});
