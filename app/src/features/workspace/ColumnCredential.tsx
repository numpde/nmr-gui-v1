import {
  forwardRef,
  type RefObject
} from "react";

import {
  credentialImportDraftForSubmission,
  credentialImportIsOpen
} from "./credential-import-workflow";
import { persistenceIsBusy } from "./credential-persistence-state";
import type {
  CredentialImportViewHandle
} from "./credential-import-view";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { useCredentialImportViewHandle } from "./use-credential-import-view-handle";
import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import { SelectableCard } from "./SelectableCard";
import type {
  WorkspaceIdentityCommands,
  WorkspaceIdentitySnapshot
} from "./workspace-view";

type ColumnCredentialProps = Readonly<{
  activeUserProjectLoadLocked: boolean;
  addButtonRef: RefObject<HTMLButtonElement | null>;
  commands: WorkspaceIdentityCommands;
  identity: WorkspaceIdentitySnapshot;
  projectLoadUnavailable: boolean;
}>;

export const ColumnCredential = forwardRef<
  CredentialImportViewHandle,
  ColumnCredentialProps
>(function ColumnCredential({
  activeUserProjectLoadLocked,
  addButtonRef,
  commands,
  identity,
  projectLoadUnavailable
}, ref) {
  const workflow = identity.importWorkflow;
  const importing = workflow.status === "importing";
  const importOpen = credentialImportIsOpen(workflow);
  const persistenceBusy = persistenceIsBusy(identity.persistence);
  const credentialInputLocked = importing || identity.credentialChangeLocked;
  const activeCredentialPersistenceLocked =
    identity.credentialChangeLocked || importOpen;
  const {
    fileInputRef,
    pasteInputRef,
    requestFocus
  } = useCredentialImportViewHandle({
    closedActionRef: addButtonRef,
    focusBlocked: credentialInputLocked,
    importOpen,
    ref
  });

  const credential = identity.credential;
  const retryRemember = "retry" in identity.persistence &&
    identity.persistence.retry === "remember";
  const users = credential === null
    ? identity.rememberedCredentials.map((facts) => ({ facts, selected: false }))
    : [
        { facts: credential, selected: true },
        ...identity.rememberedCredentials.map((facts) => ({
          facts,
          selected: false
        }))
      ];
  return (
    <div
      className="column-workspace__content"
      aria-busy={importing || persistenceBusy}
      data-horizontal-pan-background
    >
      {users.map(({ facts, selected }) => (
        <SelectableCard
          key={`${facts.credentialId}:${facts.publicKeyFingerprint}`}
          activationLabel={`Load projects for ${facts.principalRef}`}
          selected={selected}
          disabled={
            credentialInputLocked ||
            projectLoadUnavailable ||
            (selected && activeUserProjectLoadLocked)
          }
          onActivate={() => {
            const activated = commands.loadProjectsForCredential(
              facts.credentialId,
              facts.publicKeyFingerprint
            );
            if (!selected && activated && importOpen) {
              requestFocus("replace");
            }
          }}
          actions={(
            <>
              {selected && retryRemember ? (
                <button
                  type="button"
                  aria-label={`Retry saving ${facts.principalRef}`}
                  disabled={activeCredentialPersistenceLocked}
                  onClick={commands.remember}
                >
                  <span aria-hidden="true">↻</span>
                </button>
              ) : null}
              <ArmedDestructiveAction
                label={`Forget ${facts.principalRef}`}
                confirmationLabel={`Confirm forget ${facts.principalRef}`}
                disabled={selected
                  ? activeCredentialPersistenceLocked
                  : identity.credentialChangeLocked}
                onConfirm={selected
                  ? commands.forget
                  : () => commands.removeRememberedCredential(
                      facts.credentialId,
                      facts.publicKeyFingerprint
                    )}
              >
                <span aria-hidden="true">×</span>
              </ArmedDestructiveAction>
            </>
          )}
        >
          <strong>
            <ColumnOpaqueIdentifier
              value={facts.principalRef}
              label="principal reference"
            />
          </strong>
          <small>
            <ColumnOpaqueIdentifier
              value={facts.credentialId}
              label="credential ID"
            />
          </small>
        </SelectableCard>
      ))}
      {projectLoadUnavailable ? (
        <p role="alert">Signed requests require an HTTPS API origin.</p>
      ) : null}
      {credential !== null && !importOpen ? null : (
        <>
          <label className="column-workspace__field">
            <span>Credential file</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              disabled={credentialInputLocked}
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
              disabled={credentialInputLocked}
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
      {"conflict" in identity.persistence &&
      identity.persistence.conflict !== undefined ? (
        <p role="alert">{identity.persistence.conflict}</p>
      ) : null}
      {identity.persistence.status === "saving" ? (
        <p role="status">Saving user in this browser…</p>
      ) : null}
    </div>
  );
});
