// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { requireJobRef } from "../../../src/api/job-ref";
import {
  JobCancellationPanel,
  type JobCancellationPanelActions
} from "../../../src/features/workspace/JobCancellationPanel";
import type {
  JobCancellationPanelModel
} from "../../../src/features/workspace/job-cancellation-panel-model";
import {
  jobCancellationOperationRef,
  principalRef
} from "../helpers/public-api-refs";

const JOB = requireJobRef("test Job", "job:one");

function actions(): JobCancellationPanelActions {
  return {
    onBegin: vi.fn(() => true),
    onKeep: vi.fn(() => true),
    onConfirm: vi.fn(() => true),
    onRetry: vi.fn(() => true),
    onCancelPreparation: vi.fn(() => true),
    onStopWaiting: vi.fn(() => true),
    onPauseRecovery: vi.fn(() => true),
    onDiscardReceiptRecovery: vi.fn(() => true),
    onResumeRecovery: vi.fn(() => true),
    onDiscardRecovery: vi.fn(() => true)
  };
}

function model(
  cancellation: JobCancellationPanelModel["cancellation"],
  selectedAction: JobCancellationPanelModel["selectedAction"] = {
    kind: "empty"
  }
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
    await user.click(screen.getByRole("button", { name: "Keep Job" }));
    expect(bound.onKeep).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model({
      kind: "confirming",
      jobRef: JOB,
      confirmationAllowed: true
    })} actions={bound} />);
    await user.click(screen.getByRole("button", {
      name: `Confirm cancellation for ${JOB}`
    }));
    expect(bound.onConfirm).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model({
      kind: "preparing",
      message: `Preparing retry for ${JOB}.`,
      cancelLabel: "Cancel retry preparation"
    })} actions={bound} />);
    await user.click(screen.getByRole("button", {
      name: "Cancel retry preparation"
    }));
    expect(bound.onCancelPreparation).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model({
      kind: "running",
      message: "Cancelling job."
    })} actions={bound} />);
    await user.click(screen.getByRole("button", { name: "Stop waiting" }));
    expect(bound.onStopWaiting).toHaveBeenCalledOnce();
  });

  it("renders retry blocks and routes both recovery outcomes", async () => {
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
      "Finish or cancel credential replacement before retrying."
    )).toBeTruthy();
    await user.click(screen.getByRole("button", {
      name: "Pause cancellation recovery"
    }));
    expect(bound.onPauseRecovery).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model({
      kind: "unconfirmed",
      message: "Receipt missing.",
      retry: { kind: "ready", label: "Retry to recover receipt" },
      secondary: {
        kind: "discard-receipt",
        help: "The Job remains cancelled."
      }
    })} actions={bound} />);
    await user.click(screen.getByRole("button", {
      name: "Retry to recover receipt"
    }));
    await user.click(screen.getByRole("button", {
      name: "Discard receipt recovery"
    }));
    expect(bound.onRetry).toHaveBeenCalledOnce();
    expect(bound.onDiscardReceiptRecovery).toHaveBeenCalledOnce();
  });

  it("renders receipts and stopped recovery actions", async () => {
    const bound = actions();
    const user = userEvent.setup();
    const { rerender } = render(<JobCancellationPanel model={model({
      kind: "committed",
      receipt: {
        actorRef: principalRef("principal:owner"),
        operationRef: jobCancellationOperationRef(
          `job_cancellation:sha256:${"c".repeat(64)}`
        ),
        requestFingerprint: `sha256:${"a".repeat(64)}`,
        cancelledAt: "2026-08-02T11:00:00Z",
        httpStatus: 200
      }
    })} actions={bound} />);
    expect(screen.getByText("Cancellation receipt")).toBeTruthy();

    rerender(<JobCancellationPanel model={model({
      kind: "not-tracked",
      message: "Paused.",
      resume: {
        kind: "blocked",
        restoreApiOrigin: "https://api.example.test",
        restoreActorRef: principalRef("principal:owner")
      }
    })} actions={bound} />);
    expect((screen.getByRole("button", {
      name: "Resume cancellation recovery"
    }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole("button", {
      name: "Discard cancellation recovery"
    }));
    expect(bound.onDiscardRecovery).toHaveBeenCalledOnce();

    rerender(<JobCancellationPanel model={model({
      kind: "not-tracked",
      message: "Paused.",
      resume: { kind: "ready" }
    })} actions={bound} />);
    await user.click(screen.getByRole("button", {
      name: "Resume cancellation recovery"
    }));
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
      onDiscardReceiptRecovery: vi.fn(() => false),
      onDiscardRecovery: vi.fn(() => false)
    };
    const user = userEvent.setup();
    const { rerender } = render(<JobCancellationPanel model={model({
      kind: "confirming",
      jobRef: JOB,
      confirmationAllowed: true
    })} actions={bound} />);
    await user.click(screen.getByRole("button", { name: "Keep Job" }));
    rerender(<JobCancellationPanel
      model={model({ kind: "idle" }, { kind: "begin" })}
      actions={bound}
    />);
    expect(document.activeElement).not.toBe(screen.getByRole("button", {
      name: "Cancel Job"
    }));

    rerender(<JobCancellationPanel model={model({
      kind: "preparing",
      message: `Preparing cancellation for ${JOB}.`,
      cancelLabel: "Cancel preparation"
    })} actions={bound} />);
    await user.click(screen.getByRole("button", { name: "Cancel preparation" }));
    rerender(<JobCancellationPanel
      model={model({ kind: "idle" }, { kind: "begin" })}
      actions={bound}
    />);
    expect(document.activeElement).not.toBe(screen.getByRole("button", {
      name: "Cancel Job"
    }));

    rerender(<JobCancellationPanel model={model({
      kind: "unconfirmed",
      message: "Receipt missing.",
      retry: { kind: "ready", label: "Retry to recover receipt" },
      secondary: { kind: "discard-receipt", help: "Job remains cancelled." }
    })} actions={bound} />);
    const discardReceipt = screen.getByRole("button", {
      name: "Discard receipt recovery"
    });
    await user.click(discardReceipt);
    expect(document.activeElement).toBe(discardReceipt);

    rerender(<JobCancellationPanel model={model({
      kind: "not-tracked",
      message: "Paused.",
      resume: { kind: "ready" }
    })} actions={bound} />);
    const discardRecovery = screen.getByRole("button", {
      name: "Discard cancellation recovery"
    });
    await user.click(discardRecovery);
    expect(document.activeElement).toBe(discardRecovery);
  });
});
