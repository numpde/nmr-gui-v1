// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColumnUploadDeletion, ColumnUploadDeletionAction } from "../../../src/features/workspace/ColumnUploadDeletion";
import type { UploadDeletionState } from "../../../src/features/workspace/upload-deletion-state";
import type { ProjectRequestScope } from "../../../src/features/workspace/project-request-scope";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { principalRef, projectRef } from "../helpers/public-api-refs";

afterEach(cleanup);
const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
  principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
const ref = `upload:sha256:${"a".repeat(64)}`;
if (!isUploadRef(ref)) throw new Error("Invalid test reference.");
const upload = { uploadRef: ref, projectRef: scope.projectRef, creatorRef: scope.principalRef, description: "Spectrum",
  byteLength: 3, createdAt: "2026-09-09T00:00:00Z", contentHash: null, finalizedAt: null };
function fixture() {
  const commands = { start: vi.fn(), retry: vi.fn(), interrupt: vi.fn(), discard: vi.fn() };
  const show = (deletion: UploadDeletionState = { status: "idle" }, currentScope: ProjectRequestScope = scope, listed = true, blocked = false) =>
    <><ColumnUploadDeletionAction selected={listed ? { status: "success", target: { scope: currentScope, uploadRef: upload.uploadRef }, upload } : { status: "idle" }}
      state={deletion} commands={commands} blocked={blocked} />
      {deletion.status === "idle" ? null : <ColumnUploadDeletion state={deletion} scope={currentScope} ready={!blocked} commands={commands} />}</>;

  return { commands, show };
}

it("requires confirmation for the exact Upload and disarms when context changes", () => {
  const f = fixture();
  const view = render(f.show());
  fireEvent.click(screen.getByRole("button", { name: "Delete Upload" }));
  expect(f.commands.start).not.toHaveBeenCalled();
  view.rerender(f.show({ status: "idle" }, { ...scope, credentialRevision: 2 }));
  expect(screen.queryByRole("button", { name: "Delete Upload?" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Delete Upload" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete Upload?" }));
  expect(f.commands.start).toHaveBeenCalledWith({ scope: { ...scope, credentialRevision: 2 }, upload });
});

it("shows the existing stop control during deletion and blocks conflicting edits", () => {
  const f = fixture();
  const running = { status: "running" as const, target: { scope, upload }, resume: "initial" as const };
  const view = render(f.show(running));
  fireEvent.click(screen.getByRole("button", { name: "Stop waiting for deletion" }));
  expect(f.commands.interrupt).toHaveBeenCalledWith(running);
  view.rerender(f.show({ status: "idle" }, scope, true, true));
  expect(screen.getByRole("button", { name: "Delete Upload" }).getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Delete Upload" }));
  expect(f.commands.start).not.toHaveBeenCalled();
});

it("shows confirmed deletion without offering interruption or retry", () => {
  const f = fixture();
  render(f.show({ status: "committed", target: { scope, upload } }));
  expect(screen.getByText("Deletion confirmed. Updating Uploads.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Stop waiting for deletion" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Retry deletion" })).toBeNull();
});

it("keeps recovery visible after list disappearance and only retries in the original context", () => {
  const f = fixture();
  const recovery = { status: "unconfirmed" as const, target: { scope, upload }, message: "Deletion remains unconfirmed." };
  const view = render(f.show(recovery, { ...scope, projectRef: projectRef("project:other") }, false));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Retry deletion" }).disabled).toBe(true);
  view.rerender(f.show(recovery, { ...scope, credentialRevision: 2 }, false));
  fireEvent.click(screen.getByRole("button", { name: "Retry deletion" }));
  expect(f.commands.retry).toHaveBeenCalledWith(recovery);
  fireEvent.click(screen.getByRole("button", { name: "Forget recovery" }));
  expect(f.commands.discard).toHaveBeenCalledWith(recovery);
});

it("keeps earlier uncertainty visible but disables deletion retry for a purging Project", () => {
  const f = fixture();
  const recovery = { status: "unconfirmed" as const, target: { scope, upload }, retry: "blocked" as const,
    message: "The earlier deletion remains unconfirmed. Upload deletion was rejected. Operation conflict: Permanent removal of this Project has started, so it no longer accepts changes. This request did not start the removal or save the requested changes. Retrying cannot stop removal or restore the Project. Use another Project you have access to. If removal is unexpected, contact the server administrator." };
  render(f.show(recovery));
  const retry = screen.getByRole<HTMLButtonElement>("button", { name: "Retry deletion" });
  expect(retry.disabled).toBe(true);
  expect(screen.getByText("Retry is unavailable for this response. The deletion remains unconfirmed.")).toBeTruthy();
  expect(screen.getByText(recovery.message).closest("section")?.hidden).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Deletion recovery" }));
  expect(screen.queryByText(/Retry with this user/)).toBeNull();
  fireEvent.click(retry);
  expect(f.commands.retry).not.toHaveBeenCalled();
  expect(screen.getByText(recovery.message).closest("section")?.hidden).toBe(false);
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Forget recovery" }));
  expect(f.commands.discard).toHaveBeenCalledWith(recovery);
});
