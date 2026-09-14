// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { JobDeletionPanel } from "../../../src/features/workspace/JobDeletionPanel";
import { ColumnJobDeletion } from "../../../src/features/workspace/ColumnJobDeletion";
import { jobDeletionView } from "../../../src/features/workspace/job-deletion-view";
import { jobSnapshot } from "../helpers/job-snapshot";

afterEach(cleanup);
it.each(["panel", "column"])("explains deletion retry and local dismissal in the %s", presentation => {
  const job = jobSnapshot();
  const state = { status: "unconfirmed" as const, message: "The Job may already be deleted.",
    actorRef: job.submitterRef, apiOrigin: "https://api.example.test", credentialRevision: 1,
    projectRef: job.projectRef, jobRef: job.jobRef };
  const actions = { onDelete: vi.fn(), onRetry: vi.fn(), onCancelPreparation: vi.fn(), onStopWaiting: vi.fn(), onDiscardRecovery: vi.fn() };
  render(presentation === "panel"
    ? <JobDeletionPanel state={state} candidate={undefined} actions={actions} />
    : <ColumnJobDeletion model={jobDeletionView(state, undefined)} actions={actions} />);
  expect(screen.getByRole("alert").textContent).toContain("a refused retry leaves the earlier outcome unknown");
  expect(screen.getByRole("alert").textContent).toContain("only clears this tab's recovery record");
  fireEvent.click(screen.getByRole("button", { name: "Retry same deletion" }));
  expect(actions.onRetry).toHaveBeenCalledExactlyOnceWith(state);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss deletion recovery" }));
  expect(actions.onDiscardRecovery).toHaveBeenCalledExactlyOnceWith(state);
  expect(actions.onDelete).not.toHaveBeenCalled();
});
