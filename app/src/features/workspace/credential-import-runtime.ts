import {
  CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES,
  ClientSigningImportError,
  clientSigningDocumentFitsByteLimit,
  clientSigningDocumentHasExpectedShape,
  type ByteBoundedClientSigningDocumentText,
  type ImportedSigningCredential
} from "../../auth/client-signing-credential";
import { InvitationAcceptanceError } from "../../api/invitation-acceptance";
import type {
  AdmittedSigningCredential,
  CredentialImportAttempt,
  CredentialSessionChange,
  CredentialSessionController
} from "./credential-session-controller";
import type { CredentialImportFocusTarget } from "./credential-import-view";

export type CredentialImportRuntimeCapabilities = Readonly<{
  credentialChangeIsLocked: () => boolean;
  importClientSigningJson: (
    jsonText: ByteBoundedClientSigningDocumentText
  ) => Promise<ImportedSigningCredential>;
  applyCredentialSessionChange: (change: CredentialSessionChange) => void;
  retainImportedCredential: (credential: AdmittedSigningCredential) => void;
  resetFileInput: () => void;
  requestFocus: (target: CredentialImportFocusTarget) => void;
}>;

export type CredentialImportRuntime = Readonly<{
  attach: (
    capabilities: CredentialImportRuntimeCapabilities
  ) => void;
  detach: () => void;
  beginReplacement: () => void;
  cancel: () => void;
  editDraft: (nextValue: string) => boolean;
  paste: (jsonText: string) => boolean;
  submitDraft: () => void;
  importFrom: (loadDocument: () => Promise<string>) => Promise<CredentialAcquisitionResult>;
  selectFile: (file: File | undefined) => void;
  applyForgottenCredentialConsequences: () => void;
}>;

export type CredentialAcquisitionResult =
  | Readonly<{ status: "imported" }>
  | Readonly<{ status: "failed"; message: string }>;

export function createCredentialImportRuntime(
  controller: CredentialSessionController
): CredentialImportRuntime {
  let capabilities: CredentialImportRuntimeCapabilities | null = null;
  let activeFileRead: AbortController | null = null;

  function attach(
    next: CredentialImportRuntimeCapabilities
  ): void {
    capabilities = next;
  }

  function admittedCapabilities(): CredentialImportRuntimeCapabilities | null {
    const current = capabilities;
    return current !== null && !current.credentialChangeIsLocked()
      ? current
      : null;
  }

  function resetAndFocus(target: CredentialImportFocusTarget): void {
    const current = capabilities;
    if (current === null) return;
    current.resetFileInput();
    current.requestFocus(target);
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
    if (admittedCapabilities() === null) return;
    if (controller.openImport() === undefined) return;
    resetAndFocus("paste");
  }

  function cancel(): void {
    if (admittedCapabilities() === null) return;
    const credentialPresent = controller.read().credential !== null;
    abortActiveFileRead();
    if (controller.cancelImport() === undefined) return;
    resetAndFocus(credentialPresent ? "replace" : "paste");
  }

  function finishFailure(
    attempt: CredentialImportAttempt,
    message: string
  ): void {
    if (
      capabilities === null ||
      controller.failImport(attempt, message) === undefined
    ) {
      return;
    }
    resetAndFocus("paste");
  }

  async function importText(
    jsonText: string,
    existingAttempt?: CredentialImportAttempt,
    reuseIdenticalCredential = false
  ): Promise<CredentialAcquisitionResult> {
    const admitted = admittedCapabilities();
    if (admitted === null) return { status: "failed", message: "Credential loading was interrupted in this browser." };
    let attempt: CredentialImportAttempt | undefined;
    if (existingAttempt === undefined) {
      attempt = controller.beginImport(jsonText);
    } else if (controller.ownsImport(existingAttempt)) {
      attempt = controller.replaceImportDraft(existingAttempt, jsonText) ===
          undefined
        ? undefined
        : existingAttempt;
    }
    if (attempt === undefined) return { status: "failed", message: "Credential loading was interrupted in this browser." };
    if (!clientSigningDocumentFitsByteLimit(jsonText)) {
      if (controller.rejectImport(
        attempt,
        credentialDocumentTooLargeMessage()
      ) !== undefined) {
        resetAndFocus("paste");
      }
      return { status: "failed", message: credentialDocumentTooLargeMessage() };
    }
    let change: CredentialSessionChange | undefined;
    try {
      const imported = await admitted.importClientSigningJson(jsonText);
      if (capabilities === null || !controller.ownsImport(attempt)) return { status: "failed", message: "Credential loading was interrupted in this browser." };
      change = controller.completeImport(attempt, imported, reuseIdenticalCredential);
    } catch (error) {
      const message = safeCredentialImportError(error);
      finishFailure(attempt, message);
      return { status: "failed", message };
    }
    if (change === undefined || change.credential === null) return { status: "failed", message: "Credential loading was interrupted in this browser." };
    const current = capabilities;
    if (current === null) return { status: "failed", message: "Credential loading was interrupted in this browser." };
    if (change.previousCredential !== change.credential) {
      current.applyCredentialSessionChange(change);
    }
    resetAndFocus("replace");
    current.retainImportedCredential(change.credential);
    return { status: "imported" };
  }

  async function importFrom(
    loadDocument: () => Promise<string>
  ): Promise<CredentialAcquisitionResult> {
    const admitted = admittedCapabilities();
    if (admitted === null || controller.read().importWorkflow.status === "importing") {
      return { status: "failed", message: "Activation did not start because another credential operation is in progress. Finish that operation before retrying." };
    }
    controller.openImport();
    const attempt = controller.beginImport("");
    if (attempt === undefined) return { status: "failed", message: "Activation did not start because credential loading is unavailable. Reopen the workspace and the original invitation link." };
    let document: string;
    try {
      document = await loadDocument();
    } catch (error) {
      /**
       * @displayWhen Invitation document loading rejects without a structured acceptance error.
       * @evidence The browser received no credential document and cannot infer whether the invitation endpoint accepted the request.
       */
      const message = error instanceof InvitationAcceptanceError
        ? error.message
        : "No credential response was received, so invitation acceptance is unconfirmed. Check your connection before retrying “Activate”. Each accepted request is recorded as an invitation use.";
      finishFailure(attempt, message);
      return { status: "failed", message };
    }
    let completion: CredentialAcquisitionResult;
    try {
      completion = capabilities !== null && controller.ownsImport(attempt)
        ? await importText(document, attempt, true)
        : { status: "failed", message: "Credential loading was interrupted in this browser. Reopen the workspace and the original invitation link." };
    } catch {
      /**
       * @displayWhen Credential setup throws after an accepted invitation document was received.
       * @evidence API acceptance precedes local credential setup; a local failure cannot undo or establish completion of that setup.
       */
      return { status: "failed", message:
        "The API accepted the invitation, but this browser could not finish setting up the credential. Report this error to the workspace operator before retrying. Each accepted request is recorded as an invitation use."
      };
    }
    /**
     * @displayWhen Local credential admission returns a failure after invitation acceptance.
     * @evidence The accepted response establishes invitation use, while the admission result explains the local loading failure.
     */
    return completion.status === "imported" ? completion : { status: "failed", message:
      `The API accepted the invitation. ${completion.message} To import a replacement document, dismiss this invitation card first. Each accepted request is recorded as an invitation use.`
    };
  }

  function editDraft(nextValue: string): boolean {
    const admitted = admittedCapabilities();
    if (admitted === null) return false;
    const current = controller.read().importWorkflow;
    if (current.status !== "editing") return false;
    if (!clientSigningDocumentFitsByteLimit(nextValue)) {
      controller.rejectOpenImport(credentialDocumentTooLargeMessage());
      return false;
    }
    return controller.editImportDraft(nextValue) !== undefined;
  }

  function paste(jsonText: string): boolean {
    if (jsonText === "" || admittedCapabilities() === null) return false;
    if (controller.read().importWorkflow.status !== "editing") return false;
    if (editDraft(jsonText) && clientSigningDocumentHasExpectedShape(jsonText)) {
      void importText(jsonText);
    }
    return true;
  }

  function submitDraft(): void {
    if (admittedCapabilities() === null) return;
    const draft = controller.draftForSubmission();
    if (draft !== undefined) void importText(draft);
  }

  function selectFile(file: File | undefined): void {
    if (admittedCapabilities() === null || file === undefined) return;
    void importFile(file);
  }

  async function importFile(file: File): Promise<void> {
    const admitted = admittedCapabilities();
    if (admitted === null) return;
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
    if (capabilities === null || !controller.ownsImport(attempt)) return;
    await importText(jsonText, attempt);
  }

  function applyForgottenCredentialConsequences(): void {
    if (capabilities === null) return;
    resetAndFocus("paste");
  }

  function detach(): void {
    if (capabilities === null) return;
    capabilities = null;
    controller.abandonActiveImport();
    abortActiveFileRead();
  }

  return Object.freeze({
    attach,
    detach,
    beginReplacement,
    cancel,
    editDraft,
    paste,
    submitDraft,
    importFrom,
    selectFile,
    applyForgottenCredentialConsequences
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
    : "An unexpected error prevented credential loading. Try importing it again. If the problem continues, contact the workspace operator.";
}

function credentialDocumentTooLargeMessage(): string {
  return new ClientSigningImportError("document-too-large").message;
}
