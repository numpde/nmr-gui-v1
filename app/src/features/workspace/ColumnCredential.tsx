import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from "react";

import {
  credentialImportDraftForSubmission,
  credentialImportIsOpen
} from "./credential-import-workflow";
import { persistenceIsBusy } from "./credential-persistence-state";
import type {
  CredentialImportFocusTarget,
  CredentialImportViewHandle
} from "./credential-import-view";
import type {
  WorkspaceIdentityCommands,
  WorkspaceIdentitySnapshot
} from "./workspace-view";

type ColumnCredentialProps = Readonly<{
  commands: WorkspaceIdentityCommands;
  identity: WorkspaceIdentitySnapshot;
}>;

export const ColumnCredential = forwardRef<
  CredentialImportViewHandle,
  ColumnCredentialProps
>(function ColumnCredential({ commands, identity }, ref) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pasteInputRef = useRef<HTMLTextAreaElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const pendingFocusRef = useRef<CredentialImportFocusTarget | null>("paste");
  const [focusRequestRevision, setFocusRequestRevision] = useState(0);
  const workflow = identity.importWorkflow;
  const importing = workflow.status === "importing";
  const importOpen = credentialImportIsOpen(workflow);
  const persistenceBusy = persistenceIsBusy(identity.persistence);

  function requestFocus(target: CredentialImportFocusTarget): void {
    pendingFocusRef.current = target;
    setFocusRequestRevision((revision) => revision + 1);
  }

  useImperativeHandle(ref, () => ({
    resetFileInput() {
      if (fileInputRef.current !== null) fileInputRef.current.value = "";
    },
    requestFocus
  }), []);

  useEffect(() => {
    if (importing || persistenceBusy) return;
    const target = pendingFocusRef.current;
    if (target === null) return;
    const element = target === "paste"
      ? pasteInputRef.current
      : addButtonRef.current;
    if (element === null) return;
    element.focus();
    if (document.activeElement === element) pendingFocusRef.current = null;
  }, [focusRequestRevision, importOpen, importing, persistenceBusy]);

  const credential = identity.credential;
  return (
    <div
      className="column-workspace__content"
      aria-busy={importing || persistenceBusy}
    >
      {importOpen ? null : (
        <button
          ref={addButtonRef}
          type="button"
          onClick={commands.beginReplacement}
          disabled={identity.credentialChangeLocked}
        >
          Add
        </button>
      )}
      {credential === null ? null : (
        <article className="column-workspace__item" aria-current="true">
          <strong>{credential.principalRef}</strong>
          <small>{credential.credentialId}</small>
          {!importOpen ? (
            <div className="column-workspace__actions">
              <button
                type="button"
                onClick={commands.forget}
                disabled={identity.credentialChangeLocked}
              >
                Forget
              </button>
            </div>
          ) : null}
        </article>
      )}
      {credential !== null && !importOpen ? null : (
        <>
          {identity.rememberedCredentials.map((remembered) => (
            <button
              className="column-workspace__item column-workspace__choice"
              type="button"
              key={`${remembered.credentialId}:${remembered.publicKeyFingerprint}`}
              disabled={identity.credentialChangeLocked}
              onClick={() => {
                if (commands.useRememberedCredential(
                  remembered.credentialId,
                  remembered.publicKeyFingerprint
                )) requestFocus("replace");
              }}
            >
              <strong>{remembered.principalRef}</strong>
              <small>{remembered.credentialId}</small>
            </button>
          ))}
          <label className="column-workspace__field">
            <span>Credential file</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              disabled={importing || identity.credentialChangeLocked}
              onChange={(event) => {
                commands.selectFile(event.currentTarget.files?.[0]);
              }}
            />
          </label>
          <label className="column-workspace__field">
            <span>Credential JSON</span>
            <textarea
              ref={pasteInputRef}
              autoComplete="off"
              value={workflow.status === "closed" ? "" : workflow.draft}
              disabled={importing || identity.credentialChangeLocked}
              onChange={(event) => commands.changeDraft(event.currentTarget.value)}
              onPaste={(event) => {
                const handled = commands.pasteCredentialText(
                  event.clipboardData.getData("text/plain")
                );
                if (handled) event.preventDefault();
              }}
            />
          </label>
          <div className="column-workspace__actions">
            <button
              type="button"
              disabled={
                importing ||
                identity.credentialChangeLocked ||
                credentialImportDraftForSubmission(workflow) === undefined
              }
              onClick={commands.importDraft}
            >
              Import
            </button>
            {credential !== null || importing ? (
              <button
                type="button"
                disabled={identity.credentialChangeLocked}
                onClick={commands.cancelImport}
              >
                Cancel
              </button>
            ) : null}
          </div>
          {workflow.status === "editing" && workflow.error !== undefined ? (
            <p role="alert">{workflow.error}</p>
          ) : null}
        </>
      )}
      {identity.persistence.status === "error" ? (
        <p role="alert">{identity.persistence.message}</p>
      ) : null}
    </div>
  );
});
