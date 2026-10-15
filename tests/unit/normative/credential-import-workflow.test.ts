import { describe, expect, it } from "vitest";

import {
  cancelCredentialImportWorkflow,
  completeCredentialImport,
  credentialImportIsOpen,
  credentialImportIsRunning,
  credentialImportDraftForSubmission,
  credentialImportDraftShape,
  editCredentialImportDraft,
  failCredentialImport,
  openCredentialImport,
  rejectCredentialImportDraft,
  startCredentialImport
} from "../../../src/features/workspace/credential-import-workflow";
import { CLIENT_SIGNING_JSON } from "../helpers/client-signing-credential";

describe("credential-import workflow", () => {
  it("admits only plausible drafts and allows retry after an import failure", () => {
    for (const draft of ["", " ", "{", "{}", "not-json"]) {
      expect(credentialImportDraftForSubmission({ status: "editing", draft })).toBeUndefined();
    }
    expect(credentialImportDraftShape(" \n")).toBe("empty");
    expect(credentialImportDraftShape("{")).toBe("invalid");
    expect(credentialImportDraftShape(CLIENT_SIGNING_JSON)).toBe("plausible");
    expect(credentialImportDraftForSubmission({
      status: "editing", draft: CLIENT_SIGNING_JSON, error: "Browser import failed."
    })).toBe(CLIENT_SIGNING_JSON);
  });

  it("retains a failed document for inspection and clears the error on edit", () => {
    const editing = openCredentialImport();
    const importing = startCredentialImport(editing, "not-json");
    const failed = failCredentialImport(importing, "Invalid JSON.");

    expect(credentialImportIsRunning(editing)).toBe(false);
    expect(credentialImportIsRunning(importing)).toBe(true);
    expect(credentialImportIsRunning(failed)).toBe(false);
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
      editCredentialImportDraft(openCredentialImport(), "too large"),
      "Document too large."
    )).toEqual({
      status: "editing",
      draft: "",
      error: "Document too large."
    });
  });

  it("closes only after completion or cancellation with a retained credential", () => {
    const importing = startCredentialImport(
      openCredentialImport(),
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
      openCredentialImport(),
      "{}"
    ));
    expect(() => editCredentialImportDraft(closed, "{}"))
      .toThrow("while closed");
    expect(() => startCredentialImport(closed, "{}"))
      .toThrow("closed credential import");
    expect(() => failCredentialImport(openCredentialImport(), "bad"))
      .toThrow("while editing");
  });
});
