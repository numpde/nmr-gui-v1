// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { JobDeletionPanel } from "../../../src/features/workspace/JobDeletionPanel";
import { ColumnJobDeletion } from "../../../src/features/workspace/ColumnJobDeletion";
import { jobDeletionView } from "../../../src/features/workspace/job-deletion-view";
import { createJobDeletionController } from "../../../src/features/workspace/job-deletion-controller";
import { jobSnapshot } from "../helpers/job-snapshot";

afterEach(cleanup);
for (const settlement of [
  { status: "rejected", httpStatus: 403, summary: "Authorization denied: This Job is unavailable." },
  { status: "unconfirmed", message: "The connection failed before the retry response arrived." }
] as const) {
it.each(["panel", "column"])(`retains the ${settlement.status} retry cause alongside prior uncertainty in the %s`, presentation => {
  const job = jobSnapshot();
  const controller = createJobDeletionController({
    status: "running", resume: "unconfirmed", actorRef: job.submitterRef,
    apiOrigin: "https://api.example.test", credentialRevision: 1,
    projectRef: job.projectRef, jobRef: job.jobRef
  });
  const running = controller.read();
  if (running.status !== "running") throw new Error("Expected running retry.");
  controller.recordResult(running, settlement);
  const state = controller.read();
  const actions = { onDelete: vi.fn(), onRetry: vi.fn(), onCancelPreparation: vi.fn(), onStopWaiting: vi.fn(), onDiscardRecovery: vi.fn() };
  render(presentation === "panel"
    ? <JobDeletionPanel state={state} candidate={undefined} actions={actions} />
    : <ColumnJobDeletion model={jobDeletionView(state, undefined)} actions={actions} />);
  expect(screen.getByRole("alert").textContent).toContain("The earlier deletion remains unconfirmed.");
  expect(screen.getByRole("alert").textContent).toContain(
    settlement.status === "rejected" ? settlement.summary : settlement.message
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry same deletion" }));
  expect(actions.onRetry).toHaveBeenCalledExactlyOnceWith(state);
});
}

it.each(["panel", "column"])("explains deletion retry and local dismissal in the %s", presentation => {
  const job = jobSnapshot();
  const state = { status: "unconfirmed" as const, message: "The Job may already be deleted.",
    actorRef: job.submitterRef, apiOrigin: "https://api.example.test", credentialRevision: 1,
    projectRef: job.projectRef, jobRef: job.jobRef };
  const actions = { onDelete: vi.fn(), onRetry: vi.fn(), onCancelPreparation: vi.fn(), onStopWaiting: vi.fn(), onDiscardRecovery: vi.fn() };
  render(presentation === "panel"
    ? <JobDeletionPanel state={state} candidate={undefined} actions={actions} />
    : <ColumnJobDeletion model={jobDeletionView(state, undefined)} actions={actions} />);
  expect(screen.getByRole("alert").textContent).toContain("A rejected retry does not tell us whether the earlier deletion succeeded.");
  expect(screen.getByRole("alert").textContent).toContain("stops tracking this deletion in this tab; it does not undo deletion.");
  fireEvent.click(screen.getByRole("button", { name: "Retry same deletion" }));
  expect(actions.onRetry).toHaveBeenCalledExactlyOnceWith(state);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss deletion recovery" }));
  expect(actions.onDiscardRecovery).toHaveBeenCalledExactlyOnceWith(state);
  expect(actions.onDelete).not.toHaveBeenCalled();
});
