import { UPLOAD_FINALIZE_OPERATION, UPLOAD_PUBLISH_CAPABILITY_OPERATION } from "../../../src/api/upload-transfer-api";
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { publicProblemBody } from "../helpers/public-problem-response";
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
it("guards unsent Upload details until the form is closed", () => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const view = render(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={createUploadTransferController().read()}
    scope={scope} ready commands={commands} />);
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
  fireEvent.change(screen.getByLabelText("New Upload description"), { target: { value: "Unsent" } });
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
  fireEvent.change(screen.getByLabelText("New Upload description"), { target: { value: "" } });
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
  fireEvent.change(screen.getByLabelText("Choose file to upload"), {
    target: { files: [new File(["bytes"], "test.zip")] }
  });
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
  view.unmount();
  expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
});
it("does not expose earlier Upload uncertainty in another account", () => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const uploadRef = `upload:sha256:${"a".repeat(64)}`;
  if (!isUploadRef(uploadRef)) throw new Error("Invalid Upload reference.");
  const state = { status: "success" as const, scope,
    upload: { uploadRef, projectRef: scope.projectRef, byteLength: 3,
      createdAt: "2026-09-09T00:00:00Z", contentHash: "hash", finalizedAt: "2026-09-09T00:00:01Z" },
    uncertainties: [{ scope, step: { kind: "reserve" as const },
      operationRef: requireOperationRef("test", "operation:private"),
      failure: { status: "unconfirmed" as const, message: "Earlier private uncertainty." } }, {
      scope: { ...scope, principalRef: principalRef("principal:other") },
      step: { kind: "reserve" as const }, operationRef: requireOperationRef("test", "operation:other"),
      failure: { status: "unconfirmed" as const, message: "Another account uncertainty." }
    }] };
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const view = render(<ColumnUploadTransfer state={state} scope={scope} ready={false} commands={commands}
    draftOwnerMismatch reportIssue={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.queryByText(/Earlier private uncertainty/)).toBeNull();
  expect(screen.queryByLabelText("operation:private")).toBeNull();
  view.rerender(<ColumnUploadTransfer state={state} scope={scope} ready commands={commands}
    reportIssue={vi.fn()} onCancel={vi.fn()} />);
  expect(screen.getByText(/Earlier private uncertainty/)).toBeTruthy();
  expect(screen.queryByText(/Another account uncertainty/)).toBeNull();
  expect(screen.getByLabelText("operation:private")).toBeTruthy();
});

it("requires a fresh File after completion and resets inputs when the Project changes", async () => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const controller = createUploadTransferController();
  const file = new File(["abc"], "spectrum.zip");
  const view = render(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  const description = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "New Upload description" });
  const input = screen.getByLabelText("Choose file to upload");
  const fileHelp = document.getElementById(input.getAttribute("aria-describedby")!);
  expect(fileHelp?.textContent).toBe("Choose a file, or drop one file or folder here. Files and folders are packaged as ZIP archives. ZIP files are checked and may be recompressed.");
  expect(description.value).toBe("");
  fireEvent.change(screen.getByLabelText("Choose file to upload"), { target: { files: [file] } });
  await waitFor(() => expect(screen.getByText(file.name)).toBeTruthy());
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Upload file" }));
  expect(commands.start).toHaveBeenCalledWith(scope, file, "");
  const attempt = controller.begin(scope, file, { operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, filename: "spectrum.bin.zip", mediaType: "application/zip", description: "" })!;
  view.rerender(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  const ref = `upload:sha256:${"a".repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid test ref.");
  controller.complete(attempt, { uploadRef: ref, projectRef: scope.projectRef, byteLength: 3,
    createdAt: "2026-09-09T00:00:00Z", finalizedAt: "2026-09-09T00:01:00Z", contentHash: `sha256:${"b".repeat(64)}` });
  view.rerender(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Upload file" }).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Choose file to upload"), { target: { files: [file] } });
  fireEvent.change(screen.getByLabelText("New Upload description"), { target: { value: "Project-local description" } });
  view.rerender(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={{ ...scope, projectRef: projectRef("project:other") }} ready commands={commands} />);
  expect(screen.getByLabelText<HTMLInputElement>("Choose file to upload").files).toHaveLength(0);
  expect(screen.getByLabelText<HTMLTextAreaElement>("New Upload description").value).toBe("");
  expect(screen.queryByText(file.name)).toBeNull();
  expect(screen.getByText("Choose file")).toBeTruthy();
});

it("reports an unverifiable API response without inventing its cause or losing upload uncertainty", () => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const controller = createUploadTransferController();
  const attempt = controller.begin(scope, new File(["abc"], "spectrum.zip"), {
    operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, filename: "spectrum.bin.zip", mediaType: "application/zip", description: ""
  })!;
  controller.recordFailure(attempt, signedJsonMutationFailure({
    kind: "problem", httpStatus: 503, problemSource: "informative-problem-json",
    problem: { status: 503, title: "Gateway response", detail: "The upstream response timed out.", requestId: "request:diagnosis" }
  }, () => false, "Upload reservation"));
  render(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  const recovery = controller.read();
  if (recovery.status !== "recovery") throw new Error("Expected recovery");
  const text = recovery.failure.message;
  expect(screen.queryByRole("alert")).toBeNull();
  expect(text).toContain("503");
  expect(text).toMatch(/API may have accepted/);
  expect(text).not.toMatch(/may be busy|required service|limiting requests/);
  expect(text).toContain("Unverified response explanation: Gateway response: The upstream response timed out.");
  expect(text).not.toMatch(/try again|retry automatically/i);
  expect(screen.getByRole("button", { name: "Retry upload step" })).toBeTruthy();
  expect(commands.retry).not.toHaveBeenCalled();
});

it("prepares a dropped file and requires explicit submission", async () => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const view = render(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={createUploadTransferController().read()}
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
    operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, filename: "spectrum.bin.zip", mediaType: "application/zip", description: ""
  })!;
  const publishing = controller.advance(reserved, { kind: "publish", upload: {
    uploadRef: ref, projectRef: scope.projectRef, byteLength: 3, createdAt: "2026-09-09T00:00:00Z"
  } })!;
  controller.recordPublicationFailure(publishing, { status: "unconfirmed", httpStatus: capacity ? 507 : 503,
    transferProblem: { code, detail: capacity ? "This attempt did not make the uploaded file available. Free server filesystem capacity." : "The file may already be stored. Ask the storage operator to inspect it." },
    message: capacity ? "This attempt did not make the uploaded file available. Free server filesystem capacity." : "The file may already be stored. Ask the storage operator to inspect it. This response does not confirm finalization."
  });
  const view = render(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(screen.queryByText(/Finalization returned HTTP 500/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Finalize upload" })).toBeNull();
  const check = screen.getByRole<HTMLButtonElement>("button", { name: capacity ? "Republish same file after diagnosis" : "Check finalization after diagnosis" });
  expect(check.disabled).toBe(true);
  const reported = controller.read();
  if (reported.status !== "recovery") throw new Error("Expected recovery.");
  fireEvent.click(screen.getByRole("button", { name: "Upload recovery" }));
  expect(screen.getByText(reported.failure.message)).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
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
  view.rerender(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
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
    operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, filename: "spectrum.bin.zip", mediaType: "application/zip", description: ""
  })!;
  const finalizing = controller.advance(reserved, { kind: "finalize", upload: {
    uploadRef: ref, projectRef: scope.projectRef, byteLength: 3, createdAt: "2026-09-09T00:00:00Z"
  } })!;
  const problem = publicProblemBody(UPLOAD_FINALIZE_OPERATION, 503, {
    type: "urn:nmr-api:problem:service-unavailable", code: "upload_finalize_storage_cleanup_unconfirmed",
    // nmr_api/problem_mapping.py: upload_control_inspect_effect_uncertain mapping.
    detail: "This attempt did not finalize the Upload because the storage service could not confirm that storage cleanup completed durably. " +
      "The file may still be stored. Ask the server administrator to inspect this Upload's storage state and resolve the cleanup failure " +
      "before retrying finalization. Do not upload the file again solely because of this error."
  });
  controller.recordFailure(finalizing, signedJsonMutationFailure({ kind: "problem", httpStatus: 503, problemSource: "problem-json",
    problem
  }, () => false, "Upload finalization"));
  render(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(screen.queryByText(/HTTP 500/)).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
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


it.each([
  ["upload_finalize_bytes_absent", "No stored file was found for this Upload when storage was checked. This request did not finalize the Upload. Complete the file transfer for this Upload, then retry finalization. If the transfer already reported success, ask the server administrator to investigate before uploading again.", "Republish same file after diagnosis"],
  ["upload_finalize_removal_scheduled", "This request did not finalize the Upload because its stored file has been scheduled for removal. The API cannot cancel this removal; retrying finalization will not succeed. This does not confirm whether the file has already been removed. If you still need to upload the file, create a new Upload and transfer the file again.", "Create new Upload with same file"]
,
  ["upload_publish_already_finalized", "This Upload is already finalized and cannot accept another file transfer. This request did not issue an upload link or change the Upload. If you need to upload the file again or upload a different file, create a new Upload and transfer the file to it. Finalization alone does not confirm that the stored file is still available.", "Create new Upload with same file"],
  ["upload_publish_removal_scheduled", "This Upload is scheduled for storage removal and cannot accept a file transfer. This request did not issue an upload link or change the Upload. The API cannot cancel this removal; retrying this request will not make the Upload accept transfers. This does not confirm whether a stored file exists or has been removed. To upload your file, create a new Upload and transfer your copy to it.", "Create new Upload with same file"]
] as const)("renders disclosed conflict %s with its applicable phase", (code, detail, action) => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const ref = `upload:sha256:${"a".repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid fixture ref.");
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const controller = createUploadTransferController();
  const reserved = controller.begin(scope, new File(["abc"], "spectrum.zip"), {
    operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, filename: "spectrum.bin.zip", mediaType: "application/zip", description: "Sample description"
  })!;
  const publishing = controller.advance(reserved, { kind: "publish", upload: {
    uploadRef: ref, projectRef: scope.projectRef, byteLength: 3, createdAt: "2026-09-09T00:00:00Z"
  } })!;
  const publication = code.startsWith("upload_publish_");
  const attempt = publication ? publishing : controller.recordPublicationSuccess(publishing)!;
  const problem = publicProblemBody(publication ? UPLOAD_PUBLISH_CAPABILITY_OPERATION : UPLOAD_FINALIZE_OPERATION, 409, { code, detail });
  controller.recordFailure(attempt, signedJsonMutationFailure({ kind: "problem", httpStatus: 409,
    problemSource: "problem-json", problem }, () => true, publication ? "File upload authorization" : "Upload finalization"));
  const view = render(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(screen.queryByRole("alert")).toBeNull();
  if (code === "upload_publish_already_finalized") expect(view.container.textContent).not.toMatch(/removal|bytes are gone/);
  expect(screen.queryByText(/bytes may be incomplete, or removal may have begun/i)).toBeNull();
  expect(screen.queryByRole("button", { name: "Finalize upload" })).toBeNull();
  const button = screen.getByRole<HTMLButtonElement>("button", { name: action });
  if (code === "upload_finalize_bytes_absent") {
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(commands.retryAfterDiagnosis).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox", { name: /republishing the same file/ }));
    fireEvent.click(button);
    expect(commands.retryAfterDiagnosis).toHaveBeenCalledWith(controller.read());
    expect(commands.retry).not.toHaveBeenCalled();
  } else {
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(button);
    expect(commands.retry).toHaveBeenCalledWith(controller.read());
    expect(commands.start).not.toHaveBeenCalled();
    expect(commands.discard).not.toHaveBeenCalled();
    const recovery = controller.read();
    if (recovery.status !== "recovery") throw new Error("Expected recovery.");
    const replacement = controller.resume(recovery, scope, "retry", requireOperationRef("test", "operation:replacement"))!;
    controller.recordFailure(replacement, { status: "unconfirmed", message: "Reservation response lost." });
    view.rerender(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
    expect(screen.getByText(/Previous Upload:/)).toBeTruthy();
    expect(screen.getByText(/Starting this new reservation did not change the previous Upload/)).toBeTruthy();
    expect(view.container.textContent).not.toContain("its removal");
    expect(screen.queryByText(/creating this Upload/)).toBeNull();
    expect(screen.getByRole("button", { name: "Retry upload step" })).toBeTruthy();
  }
});

it.each(["finalize", "publish"] as const)("keeps an earlier %s result visible after a refused finalization", (phase) => {
  const scope = { apiOrigin: "https://api.example.test", credentialRevision: 1,
    principalRef: principalRef("principal:owner"), projectRef: projectRef("project:alpha") };
  const commands = { start: vi.fn(), retry: vi.fn(), retryAfterDiagnosis: vi.fn(), discard: vi.fn() };
  const controller = createUploadTransferController();
  const ref = `upload:sha256:${"a".repeat(64)}`;
  if (!isUploadRef(ref)) throw new Error("Invalid test ref.");
  const reserved = controller.begin(scope, new File(["abc"], "spectrum.zip"), {
    operationRef: requireOperationRef("test", "operation:one"), projectRef: scope.projectRef, byteLength: 3, filename: "spectrum.bin.zip", mediaType: "application/zip", description: ""
  })!;
  const attempt = controller.advance(reserved, { kind: phase, upload: {
    uploadRef: ref, projectRef: scope.projectRef, byteLength: 3, createdAt: "2026-09-09T00:00:00Z"
  } })!;
  const earlierMessage = phase === "finalize" ? "Finalization response lost." : "File publication response lost.";
  (phase === "finalize" ? controller.recordFailure : controller.recordPublicationFailure)(attempt, { status: "unconfirmed", message: earlierMessage });
  const first = controller.read();
  if (first.status !== "recovery") throw new Error("Expected recovery.");
  const retry = controller.resume(first, scope, "retry")!;
  controller.recordFailure(retry, { status: "rejected", httpStatus: 404, message: "Upload finalization was rejected. Upload not found." });
  const view = render(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(view.container.textContent).toContain(earlierMessage);
  expect(view.container.textContent).toMatch(phase === "finalize" ? /earlier attempt may have succeeded/i : /file-publication result does not confirm finalization/i);
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Finalize upload" }));
  expect(commands.retry).toHaveBeenCalledWith(controller.read());
  expect(commands.start).not.toHaveBeenCalled();
  const current = controller.read();
  if (current.status !== "recovery") throw new Error("Expected recovery.");
  const running = controller.resume(current, scope, "retry")!;
  controller.complete(running, { uploadRef: ref, projectRef: scope.projectRef, byteLength: 3,
    createdAt: "2026-09-09T00:00:00Z", finalizedAt: "2026-09-09T00:01:00Z", contentHash: `sha256:${"b".repeat(64)}` });
  view.rerender(<ColumnUploadTransfer reportIssue={vi.fn()} onCancel={vi.fn()} state={controller.read()} scope={scope} ready commands={commands} />);
  expect(view.container.textContent).not.toContain(earlierMessage);
});
