import { describe, expect, it } from "vitest";

import {
  cancelCredentialImportWorkflow,
  completeCredentialImport,
  createCredentialImportWorkflow,
  credentialImportIsOpen,
  editCredentialImportDraft,
  failCredentialImport,
  rejectCredentialImportDraft,
  startCredentialImport
} from "../../../src/features/workspace/credential-import-workflow";

describe("credential-import workflow", () => {
  it("retains a failed document for inspection and clears the error on edit", () => {
    const editing = createCredentialImportWorkflow();
    const importing = startCredentialImport(
      editCredentialImportDraft(editing, "not-json")
    );
    const failed = failCredentialImport(importing, "Invalid JSON.");

    expect(failed).toEqual({
      status: "editing",
      draft: "not-json",
      error: "Invalid JSON."
    });
    expect(editCredentialImportDraft(failed, "{}")).toEqual({
      status: "editing",
      draft: "{}"
    });
  });

  it("clears a rejected oversized document without inventing import progress", () => {
    expect(rejectCredentialImportDraft(
      editCredentialImportDraft(createCredentialImportWorkflow(), "too large"),
      "Document too large."
    )).toEqual({
      status: "editing",
      draft: "",
      error: "Document too large."
    });
  });

  it("closes only after completion or cancellation with a retained credential", () => {
    const importing = startCredentialImport(
      createCredentialImportWorkflow(),
      "{}"
    );
    const completed = completeCredentialImport(importing);

    expect(completed).toEqual({ status: "closed" });
    expect(credentialImportIsOpen(completed)).toBe(false);
    expect(cancelCredentialImportWorkflow(true)).toEqual(completed);
    expect(cancelCredentialImportWorkflow(false)).toEqual({
      status: "editing",
      draft: ""
    });
  });

  it("rejects transitions that contradict the active phase", () => {
    const closed = completeCredentialImport(startCredentialImport(
      createCredentialImportWorkflow(),
      "{}"
    ));
    expect(() => editCredentialImportDraft(closed, "{}"))
      .toThrow("while closed");
    expect(() => startCredentialImport(closed, "{}"))
      .toThrow("closed credential import");
    expect(() => failCredentialImport(createCredentialImportWorkflow(), "bad"))
      .toThrow("while editing");
  });
});
