// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { publicProblemBody } from "../helpers/public-problem-response";
import { requirePublicApiOperation } from "../../../src/api/public-contract-source";
import { signedJsonMutationFailure } from "../../../src/api/signed-json-mutation-failure";
import { ColumnUploadTransfer } from "../../../src/features/workspace/ColumnUploadTransfer";
import { createUploadTransferController } from "../../../src/features/workspace/upload-transfer-controller";
import { requireOperationRef } from "../../../src/api/operation-ref";
import { isUploadRef } from "../../../src/api/upload-metadata";
import { principalRef, projectRef } from "../helpers/public-api-refs";

import { stubFileTransfer } from "../helpers/file-transfer";

vi.mock("../../../src/features/workspace/upload-archive", () => ({ archiveUpload: async (file: File) => file }));
beforeEach(stubFileTransfer);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("requires a fresh File after completion and resets inputs when the Project changes", async () => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const controller = createUploadTransferController();
  const file = new File(["abc"], "spectrum.zip");
  const view = render(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  fireEvent.change(screen.getByLabelText("Choose file to upload"), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByText(file.name)).toBeTruthy());
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
  expect(commands.start).toHaveBeenCalledWith(scope, file, "");
  const attempt = controller.begin(scope, file, { operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, description: "" })!;
  view.rerender(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  const ref = `upload:sha256:${"a".repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid test ref.");
  controller.complete(attempt, { uploadRef: ref, projectRef: scope.projectRef, byteLength: 3,
    createdAt: "2026-09-09T00:00:00Z", finalizedAt: "2026-09-09T00:01:00Z", contentHash: `sha256:${"b".repeat(64)}` });
  view.rerender(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Choose file to upload"), { target: { files: [file] } });
  fireEvent.change(screen.getByLabelText("Upload description"), { target: { value: "Project-local description" } });
  view.rerender(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={{ ...scope, projectRef: projectRef("project:other") }} ready commands={commands} />);
  expect(screen.getByLabelText<HTMLInputElement>("Choose file to upload").files).toHaveLength(0);
  expect(screen.getByLabelText<HTMLTextAreaElement>("Upload description").value).toBe("");
  expect(screen.queryByText(file.name)).toBeNull();
  expect(screen.getByText("Choose file")).toBeTruthy();
});

it("reports an unverifiable API response without inventing its cause or losing upload uncertainty", () => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const controller = createUploadTransferController();
  const attempt = controller.begin(scope, new File(["abc"], "spectrum.zip"), {
    operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, description: ""
  })!;
  controller.recordFailure(attempt, signedJsonMutationFailure({
    kind: "problem", httpStatus: 503, problemSource: "informative-problem-json",
    problem: { status: 503, title: "private-response-title", detail: "private-response-detail", requestId: "request:diagnosis" }
  }, () => false, "Upload reservation"));
  render(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  const text = screen.getByRole("alert").textContent!;
  expect(text).toContain("503");
  expect(text).toMatch(/API may have accepted/);
  expect(text).not.toMatch(/may be busy|required service|limiting requests/);
  expect(text).not.toContain("private-response");
  expect(text).not.toMatch(/try again|retry automatically/i);
  expect(screen.getByRole("button", { name: "Retry upload step" })).toBeTruthy();
  expect(commands.retry).not.toHaveBeenCalled();
});

it("prepares a dropped file and requires explicit submission", async () => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const view = render(<ColumnUploadTransfer onCancel={vi.fn()} state={createUploadTransferController().read()}
    scope={scope} ready commands={commands} />);
  const selected = new File(["bytes"], "dropped.zip");
  const input = screen.getByLabelText<HTMLInputElement>("Choose file to upload");
  // jsdom has no native DataTransfer or writable FileList; browser proof covers that boundary.
  Object.defineProperty(input, "files", { writable: true, value: [] });

  try {
    fireEvent.drop(view.container.querySelector(".column-upload-form")!, { dataTransfer: {
      types: ["Files"], items: [{ kind: "file", getAsFile: () => selected }]
    } });
    await waitFor(() => expect(screen.getByText("dropped.zip")).toBeTruthy());
    expect(input.files?.[0]).toBe(selected);
    expect(commands.start).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
    expect(commands.start).toHaveBeenCalledWith(scope, selected, "");
  } finally { vi.unstubAllGlobals(); }
});

it.each(["upload_transfer_publish_effect_uncertain", "upload_transfer_filesystem_full"])("requires storage diagnosis for %s before continuing", (code) => {
  const capacity = code === "upload_transfer_filesystem_full";
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const ref = `upload:sha256:${"a".repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid fixture ref.");
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const controller = createUploadTransferController();
  const reserved = controller.begin(scope, new File(["abc"], "spectrum.zip"), {
    operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, description: ""
  })!;
  const publishing = controller.advance(reserved, { kind: "publish", upload: {
    uploadRef: ref, projectRef: scope.projectRef, byteLength: 3, createdAt: "2026-09-09T00:00:00Z"
  } })!;
  controller.recordPublicationFailure(publishing, { status: "unconfirmed", httpStatus: capacity ? 507 : 503,
    transferProblem: { code, detail: capacity ? "This attempt did not make the uploaded file available. Free server filesystem capacity." : "The file may already be stored. Ask the storage operator to inspect it." },
    message: capacity ? "This attempt did not make the uploaded file available. Free server filesystem capacity." : "The file may already be stored. Ask the storage operator to inspect it. This response does not confirm finalization."
  });
  const view = render(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(screen.queryByText(/Finalization returned HTTP 500/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Finalize upload" })).toBeNull();
  const check = screen.getByRole<HTMLButtonElement>("button", { name: capacity ? "Republish same file after diagnosis" : "Check finalization after diagnosis" });
  expect(check.disabled).toBe(true);
  fireEvent.click(check);
  expect(commands.retryAfterDiagnosis).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox", { name: `The operator confirmed that ${capacity ? "republishing the same file" : "checking finalization"} for this Upload is safe.` }));
  expect(check.disabled).toBe(false);
  fireEvent.click(check);
  expect(commands.retryAfterDiagnosis).toHaveBeenCalledWith(controller.read());
  expect(commands.retry).not.toHaveBeenCalled();
  const recovery = controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected recovery.");
  let checking = controller.resume(recovery, scope, "operator-confirmed")!;
  if (checking.step.kind === "publish") checking = controller.advance(checking, { kind: "finalize", upload: checking.step.upload })!;
  controller.recordFailure(checking, { status: "unconfirmed", httpStatus: 500, message: "Finalization needs diagnosis." });
  view.rerender(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Retry finalization after diagnosis" }).disabled).toBe(true);
  expect(screen.getByRole<HTMLInputElement>("checkbox").checked).toBe(false);
});


it("requires diagnosis of a disclosed finalization cleanup failure without inventing HTTP 500", () => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const ref = `upload:sha256:${"a".repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid fixture ref.");
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const controller = createUploadTransferController();
  const reserved = controller.begin(scope, new File(["abc"], "spectrum.zip"), {
    operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, description: ""
  })!;
  const finalizing = controller.advance(reserved, { kind: "finalize", upload: {
    uploadRef: ref, projectRef: scope.projectRef, byteLength: 3, createdAt: "2026-09-09T00:00:00Z"
  } })!;
  const problem = publicProblemBody(requirePublicApiOperation("/v1/uploads/{upload_ref}/finalize", "post"), 503, {
    type: "urn:nmr-api:problem:service-unavailable", code: "upload_finalize_storage_cleanup_unconfirmed",
    // nmr_api/problem_mapping.py: upload_control_inspect_effect_uncertain mapping.
    detail: "This attempt did not finalize the Upload because the storage service could not confirm that storage cleanup completed durably. " +
      "The file may still be stored. Ask the server administrator to inspect this Upload's storage state and resolve the cleanup failure " +
      "before retrying finalization. Do not upload the file again solely because of this error."
  });
  controller.recordFailure(finalizing, signedJsonMutationFailure({ kind: "problem", httpStatus: 503, problemSource: "problem-json",
    problem
  }, () => false, "Upload finalization"));
  render(<ColumnUploadTransfer onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(screen.queryByText(/HTTP 500/)).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain("file may still be stored");
  expect(screen.queryByRole("button", { name: "Finalize upload" })).toBeNull();
  const retry = screen.getByRole<HTMLButtonElement>("button", { name: "Retry finalization after diagnosis" });
  expect(retry.disabled).toBe(true);
  fireEvent.click(retry);
  expect(commands.retryAfterDiagnosis).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(retry.disabled).toBe(false);
  fireEvent.click(retry);
  expect(commands.retryAfterDiagnosis).toHaveBeenCalledWith(controller.read());
});
