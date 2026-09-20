// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColumnUploadDownload, ColumnUploadDownloadAction } from "../../../src/features/workspace/ColumnUploadDownload";
import type { SelectedUploadTarget } from "../../../src/features/workspace/selected-upload-state";
import type { UploadMetadata } from "../../../src/api/upload-metadata";

afterEach(cleanup);

it("keeps download unavailable while cancellation waits for the chosen file", () => {
  const target = { uploadRef: `upload:sha256:${"a".repeat(64)}` } as SelectedUploadTarget;
  const upload = { byteLength: 3, finalizedAt: "2026-09-20T00:00:00Z" } as UploadMetadata;
  const state = { status: "stopping" as const, attempt: { target, upload }, received: 3 };
  const commands = { start: vi.fn(), cancel: vi.fn(), dismiss: vi.fn() };
  render(<>
    <ColumnUploadDownloadAction selected={{ status: "success", target, upload }} state={state}
      deletion={{ status: "idle" }} ready={true} commands={commands} />
    <ColumnUploadDownload state={state} commands={commands} />
  </>);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Download file" }).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "Cancel download" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Dismiss download status" })).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("The file may still be saved");
});
