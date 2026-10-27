// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColumnUploadDescription, ColumnUploadDescriptionRecovery } from "../../../src/features/workspace/ColumnUploadDescription";
import type { UploadMetadata } from "../../../src/api/upload-metadata";
import type { SelectedUploadTarget } from "../../../src/features/workspace/selected-upload-state";
import type { UploadDescriptionState } from "../../../src/features/workspace/upload-description-state";

const target = { scope: { apiOrigin: "https://api.test", principalRef: "principal:owner",
  projectRef: "project:alpha", credentialRevision: 1 }, uploadRef: `upload:sha256:${"a".repeat(64)}` } as SelectedUploadTarget;
const upload = { uploadRef: target.uploadRef, description: "Saved" } as UploadMetadata;
const commands = { save: vi.fn(), interrupt: vi.fn(), discard: vi.fn() };
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("guides editing an empty description without treating the hint as saved text", () => {
  render(<ColumnUploadDescription target={target} upload={{ ...upload, description: "" }}
    commands={commands} state={{ status: "idle" }} ready />);
  const field = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Upload description" });
  expect(field.placeholder).toBe("Describe this upload briefly.");
  expect(field.value).toBe("");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save description" }).disabled).toBe(true);
  fireEvent.change(field, { target: { value: "Spectrum" } });
  fireEvent.click(screen.getByRole("button", { name: "Reset to saved description" }));
  expect(field.value).toBe("");
  expect(field.placeholder).toBe("Describe this upload briefly.");
  expect(commands.save).not.toHaveBeenCalled();
});

it("retains unsent text through a refresh failure without allowing a save", () => {
  const props = { target, upload, commands, state: { status: "idle" } as UploadDescriptionState };
  const view = render(<ColumnUploadDescription {...props} ready />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Unsent" } });
  view.rerender(<ColumnUploadDescription {...props} ready={false} />);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Unsent");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Save description" }).disabled).toBe(true);
  view.rerender(<ColumnUploadDescription {...props} ready upload={{ ...upload, description: "Remote" }} />);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Unsent");
  fireEvent.click(screen.getByRole("button", { name: "Reset to saved description" }));
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Remote");
});

it("keeps remounted running saves read-only and restores observed intent only on request", () => {
  const attempt = { target, base: upload, description: "Attempted" };
  const view = render(<ColumnUploadDescription target={target} upload={upload} commands={commands}
    state={{ ...attempt, status: "running" }} ready />);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").readOnly).toBe(true);
  view.rerender(<ColumnUploadDescription target={target} upload={upload} commands={commands}
    state={{ ...attempt, status: "observed", message: "The earlier save remains unconfirmed." }} ready />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Newer local text" } });
  view.rerender(<ColumnUploadDescription target={target} upload={{ ...upload, description: "Read back" }} commands={commands}
    state={{ ...attempt, status: "observed", message: "The earlier save remains unconfirmed." }} ready />);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Newer local text");
  fireEvent.click(screen.getByRole("button", { name: "Restore attempted text to editor" }));
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Attempted");
  expect(commands.save).not.toHaveBeenCalled();
});

it("lets an explicit invalid submission reach its validation owner and focuses the field", () => {
  render(<ColumnUploadDescription target={target} upload={upload} commands={commands} state={{ status: "idle" }} ready />);
  const input = screen.getByRole<HTMLTextAreaElement>("textbox");
  fireEvent.change(input, { target: { value: "\u0000" } });
  const save = screen.getByRole<HTMLButtonElement>("button", { name: "Save description" });
  expect(save.disabled).toBe(false);
  fireEvent.click(save);
  expect(commands.save).toHaveBeenCalledExactlyOnceWith(target, "\u0000");
  expect(document.activeElement).toBe(input);
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["preparing", "running"] as const)("keeps %s interruption beside Save and Reset", (status) => {
  const state = { status, target, base: upload, description: "Updated" } as const;
  render(<ColumnUploadDescription target={target} upload={upload} commands={commands} state={state} ready
    recoveryControls={<ColumnUploadDescriptionRecovery state={state} scope={target.scope} ready reading={false}
      commands={commands} reads={{ select: vi.fn(), refresh: vi.fn() }} inline />} />);
  const stop = screen.getByRole("button", { name: status === "preparing" ? "Cancel preparation" : "Stop waiting" });
  expect(stop.parentElement).toBe(screen.getByRole("button", { name: "Save description" }).parentElement);
  fireEvent.click(stop);
  expect(commands.interrupt).toHaveBeenCalledExactlyOnceWith(state);
});

it("keeps the active resource interruption reachable after credential replacement", () => {
  const state = { status: "running", target, base: upload, description: "Updated" } as const;
  const newTarget = { ...target, scope: { ...target.scope, credentialRevision: 2 } };
  render(<ColumnUploadDescription target={newTarget} upload={upload} commands={commands} state={state} ready />);
  fireEvent.click(screen.getByRole("button", { name: "Stop waiting" }));
  expect(commands.interrupt).toHaveBeenCalledExactlyOnceWith(state);
});

it("keeps interruption in the recovery card when another Upload is displayed", () => {
  const state = { status: "preparing", target, base: upload, description: "Updated" } as const;
  render(<ColumnUploadDescriptionRecovery state={state} scope={target.scope} ready reading={false}
    commands={commands} reads={{ select: vi.fn(), refresh: vi.fn() }} />);
  fireEvent.click(screen.getByRole("button", { name: "Cancel preparation" }));
  expect(commands.interrupt).toHaveBeenCalledExactlyOnceWith(state);
});
