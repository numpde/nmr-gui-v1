// @vitest-environment jsdom
import { cardReferenceControlViolations } from "../helpers/card-reference-controls";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ColumnUploadDetails } from "../../../src/features/workspace/ColumnUploadDetails";
import type { SelectedUploadTarget } from "../../../src/features/workspace/selected-upload-state";
import type { UploadMetadata } from "../../../src/api/upload-metadata";

afterEach(cleanup);
const target = { scope: { projectRef: "project:alpha" }, uploadRef: `upload:sha256:${"a".repeat(64)}` } as SelectedUploadTarget;
const upload = { uploadRef: target.uploadRef, description: "Spectra", byteLength: 1024,
  createdAt: "2026-09-20T12:00:00Z", finalizedAt: null, creatorRef: "principal:owner" } as UploadMetadata;

it("uses the column state presentation until metadata exists without inventing a summary", () => {
  const view = render(<ColumnUploadDetails state={{ status: "idle" }} identityColorKey={1} actions={null} description={null} />);
  expect(screen.getByRole("status").textContent).toContain("Upload details unknown.");
  expect(screen.queryByRole("article")).toBeNull();
  view.rerender(<ColumnUploadDetails state={{ status: "running", target }} identityColorKey={1} actions={null} description={null} />);
  expect(screen.getByRole("status").textContent).toContain("Loading Upload details.");
  expect(screen.queryByRole("article")).toBeNull();
});

it("keeps the description primary, metadata grouped, and deletion outside the summary", () => {
  render(<ColumnUploadDetails state={{ status: "success", target, upload }} identityColorKey={1}
    description={<textarea aria-label="Upload description" defaultValue="Spectra" />}
    actions={<button>Delete Upload</button>} />);
  expect.soft(cardReferenceControlViolations(document.body)).toEqual([]);
  const summary = screen.getByRole("article");
  expect(summary.querySelector(".detail-card-header__primary")?.contains(screen.getByRole("textbox"))).toBe(true);
  expect(summary.getAttribute("data-card-reference")).toBe(target.uploadRef);
  expect(screen.getByRole("button", { name: "Show Upload reference" }).closest(".detail-card-header")).toBeTruthy();
  expect(screen.getByText("Created by").closest("section")?.hidden).toBe(true);
  expect(summary.contains(screen.getByRole("button", { name: "Delete Upload" }))).toBe(false);
});

it("retains the editor on read failure without duplicating its reported diagnostic", () => {
  render(<ColumnUploadDetails state={{ status: "error", target, upload, message: "Private diagnostic" }} identityColorKey={1}
    description={<textarea aria-label="Upload description" defaultValue="Local edits" />} actions={null} />);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").value).toBe("Local edits");
  expect(screen.getByRole("status").textContent).toContain("Upload details unavailable.");
  expect(screen.queryByText("Private diagnostic")).toBeNull();
});
