// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ColumnUploadTransfer } from "../../../src/features/workspace/ColumnUploadTransfer";
import { createUploadTransferController } from "../../../src/features/workspace/upload-transfer-controller";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { principalRef, projectRef } from "../helpers/public-api-refs";

afterEach(cleanup);
it("requires a fresh File after completion and resets inputs when the Project changes", () => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const controller = createUploadTransferController();
  const file = new File(["abc"], "spectrum.txt");
  const view = render(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  fireEvent.change(screen.getByLabelText("File to upload"), { target: { files: [file] } });
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(false);
  const attempt = controller.begin(scope, file, { operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, description: "" })!;
  view.rerender(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  const ref = `upload:sha256:${"a".repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid test ref.");
  controller.complete(attempt, { uploadRef: ref, projectRef: scope.projectRef, byteLength: 3,
    createdAt: "2026-09-09T00:00:00Z", finalizedAt: "2026-09-09T00:01:00Z", contentHash: `sha256:${"b".repeat(64)}` });
  view.rerender(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("File to upload"), { target: { files: [file] } });
  fireEvent.change(screen.getByLabelText("Upload description"), { target: { value: "Project-local description" } });
  view.rerender(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={{ ...scope, projectRef: projectRef("project:other") }} ready commands={commands} />);
  expect(screen.getByLabelText<HTMLInputElement>("File to upload").files).toHaveLength(0);
  expect(screen.getByLabelText<HTMLTextAreaElement>("Upload description").value).toBe("");
});
