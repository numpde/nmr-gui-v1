import {
  CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES,
  ClientSigningImportError,
  clientSigningDocumentFitsByteLimit,
  type ImportedSigningCredential
} from "../../auth/client-signing-credential";
import type {
  AdmittedSigningCredential,
  CredentialImportAttempt,
  CredentialSessionChange,
  CredentialSessionController
} from "./credential-session-controller";

export type CredentialImportFocusTarget = "paste" | "replace";

export type CredentialImportRuntimeCapabilities = Readonly<{
  credentialChangeIsLocked: () => boolean;
  supersedeRestore: () => void;
  importClientSigningJson: (
    jsonText: string
  ) => Promise<ImportedSigningCredential>;
  applyCredentialSessionChange: (change: CredentialSessionChange) => void;
  keepSessionOnly: (credential: AdmittedSigningCredential) => Promise<void>;
  resetFileInput: () => void;
  requestFocus: (target: CredentialImportFocusTarget) => void;
}>;

export type CredentialImportRuntime = Readonly<{
  updateCapabilities: (
    capabilities: CredentialImportRuntimeCapabilities
  ) => void;
  beginReplacement: () => void;
  cancel: () => void;
  editDraft: (nextValue: string) => boolean;
  paste: (jsonText: string) => boolean;
  submitDraft: () => void;
  selectFile: (file: File | undefined) => void;
  applyForgottenCredentialConsequences: () => void;
  dispose: () => void;
}>;

export function createCredentialImportRuntime(
  controller: CredentialSessionController,
  initialCapabilities: CredentialImportRuntimeCapabilities
): CredentialImportRuntime {
  let capabilities = initialCapabilities;
  let activeFileRead: AbortController | null = null;
  let disposed = false;

  function updateCapabilities(
    next: CredentialImportRuntimeCapabilities
  ): void {
    capabilities = next;
  }

  function admitted(): boolean {
    return !disposed && !capabilities.credentialChangeIsLocked();
  }

  function resetAndFocus(target: CredentialImportFocusTarget): void {
    capabilities.resetFileInput();
    capabilities.requestFocus(target);
  }

  function abortActiveFileRead(): void {
    const active = activeFileRead;
    if (active === null) return;
    activeFileRead = null;
    active.abort();
  }

  function releaseActiveFileRead(active: AbortController): void {
    if (activeFileRead === active) activeFileRead = null;
  }

  function beginReplacement(): void {
    if (!admitted()) return;
    if (controller.openImport() === undefined) return;
    resetAndFocus("paste");
  }

  function cancel(): void {
    if (!admitted()) return;
    const credentialPresent = controller.read().credential !== null;
    abortActiveFileRead();
    if (controller.cancelImport() === undefined) return;
    resetAndFocus(credentialPresent ? "replace" : "paste");
  }

  function finishFailure(
    attempt: CredentialImportAttempt,
    message: string
  ): void {
    if (disposed || controller.failImport(attempt, message) === undefined) {
      return;
    }
    resetAndFocus("paste");
  }

  async function importText(
    jsonText: string,
    existingAttempt?: CredentialImportAttempt
  ): Promise<void> {
    if (!admitted()) return;
    let attempt: CredentialImportAttempt | undefined;
    if (existingAttempt === undefined) {
      capabilities.supersedeRestore();
      attempt = controller.beginImport(jsonText);
    } else if (controller.ownsImport(existingAttempt)) {
      attempt = controller.replaceImportDraft(existingAttempt, jsonText) ===
          undefined
        ? undefined
        : existingAttempt;
    }
    if (attempt === undefined) return;
    if (!clientSigningDocumentFitsByteLimit(jsonText)) {
      if (controller.rejectImport(
        attempt,
        credentialDocumentTooLargeMessage()
      ) !== undefined) {
        resetAndFocus("paste");
      }
      return;
    }
    try {
      const imported = await capabilities.importClientSigningJson(jsonText);
      if (disposed || !controller.ownsImport(attempt)) return;
      const change = controller.completeImport(attempt, imported);
      if (change === undefined || change.credential === null) return;
      capabilities.applyCredentialSessionChange(change);
      resetAndFocus("replace");
      void capabilities.keepSessionOnly(change.credential);
    } catch (error) {
      finishFailure(attempt, safeCredentialImportError(error));
    }
  }

  function editDraft(nextValue: string): boolean {
    if (!admitted()) return false;
    const current = controller.read().importWorkflow;
    if (current.status !== "editing") return false;
    capabilities.supersedeRestore();
    if (!clientSigningDocumentFitsByteLimit(nextValue)) {
      controller.rejectOpenImport(credentialDocumentTooLargeMessage());
      return false;
    }
    return controller.editImportDraft(nextValue) !== undefined;
  }

  function paste(jsonText: string): boolean {
    if (jsonText === "" || !admitted()) return false;
    if (controller.read().importWorkflow.status !== "editing") return false;
    if (editDraft(jsonText)) void importText(jsonText);
    return true;
  }

  function submitDraft(): void {
    if (!admitted()) return;
    const draft = controller.draftForSubmission();
    if (draft !== undefined) void importText(draft);
  }

  function selectFile(file: File | undefined): void {
    if (!admitted() || file === undefined) return;
    void importFile(file);
  }

  async function importFile(file: File): Promise<void> {
    capabilities.supersedeRestore();
    abortActiveFileRead();
    if (file.size > CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES) {
      if (controller.rejectOpenImport(
        credentialDocumentTooLargeMessage()
      ) !== undefined) {
        resetAndFocus("paste");
      }
      return;
    }
    const attempt = controller.beginImport("");
    if (attempt === undefined) return;
    const active = new AbortController();
    activeFileRead = active;
    let jsonText: string;
    try {
      jsonText = await readFileText(file, active.signal);
    } catch {
      if (controller.ownsImport(attempt)) {
        finishFailure(attempt, safeCredentialImportError(
          new Error("Credential file could not be read.")
        ));
      }
      return;
    } finally {
      releaseActiveFileRead(active);
    }
    if (disposed || !controller.ownsImport(attempt)) return;
    await importText(jsonText, attempt);
  }

  function applyForgottenCredentialConsequences(): void {
    if (disposed) return;
    resetAndFocus("paste");
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    controller.abandonActiveImport();
    abortActiveFileRead();
  }

  return Object.freeze({
    updateCapabilities,
    beginReplacement,
    cancel,
    editDraft,
    paste,
    submitDraft,
    selectFile,
    applyForgottenCredentialConsequences,
    dispose
  });
}

function readFileText(file: File, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => {
      signal.removeEventListener("abort", abortReader);
      reader.onload = null;
      reader.onerror = null;
      reader.onabort = null;
    };
    const abortReader = () => reader.abort();
    if (signal.aborted) {
      reject(new Error("Credential file read was aborted."));
      return;
    }
    signal.addEventListener("abort", abortReader, { once: true });
    reader.onload = () => {
      const result = reader.result;
      cleanup();
      if (typeof result === "string") resolve(result);
      else reject(new Error("Credential file could not be read."));
    };
    reader.onerror = () => {
      const error = reader.error;
      cleanup();
      reject(error ?? new Error("Credential file could not be read."));
    };
    reader.onabort = () => {
      cleanup();
      reject(new Error("Credential file read was aborted."));
    };
    try {
      reader.readAsText(file);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

function safeCredentialImportError(error: unknown): string {
  return error instanceof ClientSigningImportError
    ? error.message
    : "User signing credential import failed. The document could not be imported.";
}

function credentialDocumentTooLargeMessage(): string {
  return new ClientSigningImportError("document-too-large").message;
}
