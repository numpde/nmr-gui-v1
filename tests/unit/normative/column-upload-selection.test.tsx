// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColumnJobUploadSet } from "../../../src/features/workspace/ColumnJobUploadSet";
import { ColumnUploads } from "../../../src/features/workspace/ColumnUploads";
import { selectJobSnapshot } from "../../../src/features/workspace/selected-job-state";
import type { JobUploadSetState } from "../../../src/features/workspace/job-upload-set-state";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { requireJobRef } from "../../../src/api/job-ref";
import { principalRef, projectRef } from "../helpers/public-api-refs";
import { jobSnapshot } from "../helpers/job-snapshot";

afterEach(cleanup);
const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("test Job", "job:attachments") };
const job = selectJobSnapshot(scope, jobSnapshot({ jobRef: scope.jobRef, projectRef: scope.projectRef }))!;
const refs = ["a", "b"].map((hex) => {
  const ref = `upload:sha256:${hex.repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid test reference.");
  return ref;
});
const upload = { uploadRef: refs[1]!, projectRef: scope.projectRef, creatorRef: scope.principalRef,
  description: "New spectrum", byteLength: 3, createdAt: "2026-09-09T00:00:00Z",
  contentHash: `sha256:${"c".repeat(64)}`, finalizedAt: "2026-09-09T00:01:00Z" };
function commands() {
  return { read: vi.fn(), beginEdit: vi.fn(), attach: vi.fn(), detach: vi.fn(), restore: vi.fn(),
    save: vi.fn(), cancelEdit: vi.fn(), discardRecovery: vi.fn() };
}

it("keeps staged additions and off-page attachments editable after the metadata directory empties", () => {
  const actions = commands();
  const state: JobUploadSetState = { recovery: null, view: {
    status: "editing", scope, uploadRefs: [refs[0]!], additions: [upload], removals: []
  } };
  render(<>
    <ColumnJobUploadSet manualReadStatus="ready" identityColorKey={0} job={job} state={state} commands={actions} ready />
    <ColumnUploads identityColorKey={0} job={job} jobUploadSet={state} jobUploadCommands={actions} ready
      state={{ status: "success", scope, consumedCursors: [], page: { uploads: [], nextCursor: null } }}
      scope={scope} commands={{ read: vi.fn() }} />
  </>);
  expect(screen.getByText("2 uploads selected · 1 added")).toBeTruthy();
  const added = screen.getByRole<HTMLInputElement>("checkbox", { name: `Use ${refs[1]} for this Job` });
  const existing = screen.getByRole<HTMLInputElement>("checkbox", { name: `Use ${refs[0]} for this Job` });
  expect(added.checked).toBe(true);
  expect(existing.checked).toBe(true);
  fireEvent.click(added);
  expect(actions.detach).toHaveBeenCalledWith(state.view, job, refs[1]);
  fireEvent.click(existing);
  expect(actions.detach).toHaveBeenCalledWith(state.view, job, refs[0]);
  expect(actions.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Save upload selection" }));
  expect(actions.save).toHaveBeenCalledWith(state.view, job);
  fireEvent.click(screen.getByRole("button", { name: "Cancel upload selection edit" }));
  expect(actions.cancelEdit).toHaveBeenCalledWith(state.view);
});

it("allows restoring an off-page removal without inventing Upload metadata", () => {
  const actions = commands();
  const state: JobUploadSetState = { recovery: null, view: {
    status: "editing", scope, uploadRefs: [refs[0]!], additions: [], removals: [refs[0]!]
  } };
  render(<ColumnUploads identityColorKey={0} job={job} jobUploadSet={state} jobUploadCommands={actions} ready
    state={{ status: "idle" }} scope={scope} commands={{ read: vi.fn() }} />);
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox", { name: `Use ${refs[0]} for this Job` });
  expect(checkbox.checked).toBe(false);
  fireEvent.click(checkbox);
  expect(actions.restore).toHaveBeenCalledWith(state.view, job, refs[0]);
  expect(actions.attach).not.toHaveBeenCalled();
});

it("retains recovery without a displayed Job and does not mark another Job's read unconfirmed", () => {
  const actions = commands();
  const state: JobUploadSetState = {
    view: { status: "ready", scope, uploadRefs: [refs[0]!] },
    recovery: { scope: { ...scope, jobRef: requireJobRef("other Job", "job:other") }, message: "Response lost." }
  };
  render(<>
    <ColumnJobUploadSet manualReadStatus="ready" identityColorKey={0} job={undefined} state={state} commands={actions} ready />
    <ColumnUploads identityColorKey={0} job={job} jobUploadSet={state} jobUploadCommands={actions} ready
      state={{ status: "idle" }} scope={scope} commands={{ read: vi.fn() }} />
  </>);
  expect(screen.getByText("Attachment update unconfirmed")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Edit upload selection" })).toBeNull();
  expect(screen.queryByText("Selection unconfirmed")).toBeNull();
  expect(screen.getByText("Selected")).toBeTruthy();
});

it("disables Save when a Job opens with a pending Upload in its draft", () => {
  const state: JobUploadSetState = { recovery: null, view: {
    status: "editing", scope, uploadRefs: [], additions: [{ ...upload, contentHash: null, finalizedAt: null }], removals: []
  } };
  const openJob = selectJobSnapshot(scope, jobSnapshot({ jobRef: scope.jobRef, projectRef: scope.projectRef, state: "open" }))!;
  render(<ColumnJobUploadSet manualReadStatus="ready" identityColorKey={0} job={openJob} state={state} commands={commands()} ready />);
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save upload selection" });
  expect(save.disabled).toBe(true);
  expect(save.title).toBe("Unselect unfinished uploads before saving changes to an open Job.");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Cancel upload selection edit" }).disabled).toBe(false);
});
