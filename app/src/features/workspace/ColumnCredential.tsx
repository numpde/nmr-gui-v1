import {
  forwardRef,
  type RefObject
} from "react";

import {
  credentialImportDraftForSubmission,
  credentialImportIsOpen
} from "./credential-import-workflow";
import type {
  CredentialImportViewHandle
} from "./credential-import-view";
import { ColumnOpaqueIdentifier } from "./ColumnOpaqueIdentifier";
import { ColumnStateIndicator } from "./ColumnStateIndicator";
import { sameSigningCredentialIdentity } from "./signing-credential-facts";
import { useCredentialImportViewHandle } from "./use-credential-import-view-handle";
import { ColumnArmedSymbolButton } from "./ColumnArmedSymbolButton";
import { InteractiveCard } from "./InteractiveCard";
import { ColumnSymbolButton } from "./ColumnSymbolButton";
import { principalIdentityColor } from "../../ui/identity-color";
import type {
  WorkspaceIdentityCommands,
  WorkspaceIdentitySnapshot
} from "./workspace-view";

type ColumnCredentialProps = Readonly<{
  addButtonRef: RefObject<HTMLButtonElement | null>;
  commands: WorkspaceIdentityCommands;
  identity: WorkspaceIdentitySnapshot;
  identityColorKey: number;
  onProjectsRevealRequested: () => void;
  projectLoadUnavailable: boolean;
}>;

export const ColumnCredential = forwardRef<
  CredentialImportViewHandle,
  ColumnCredentialProps
>(function ColumnCredential({
  addButtonRef,
  commands,
  identity,
  identityColorKey,
  onProjectsRevealRequested,
  projectLoadUnavailable
}, ref) {
  const workflow = identity.importWorkflow;
  const importing = workflow.status === "importing";
  const importOpen = credentialImportIsOpen(workflow);
  const loadingLabel = userLoadingLabel(identity, importing);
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
  const rememberedUsers = identity.rememberedCredentials.map((facts) => {
    const selected = credential !== null &&
      sameSigningCredentialIdentity(facts, credential);
    return { facts: selected ? credential : facts, selected };
  });
  const users = credential === null || rememberedUsers.some(({ selected }) =>
    selected
  )
    ? rememberedUsers
    : [...rememberedUsers, { facts: credential, selected: true }];
  return (
    <div
      className="column-workspace__content"
      data-horizontal-pan-background
    >
      {users.map(({ facts, selected }) => (
        <InteractiveCard
          key={`${facts.credentialId}:${facts.publicKeyFingerprint}`}
          activation={{
            label: `Show projects for ${facts.principalRef}`,
            selected,
            disabled: !selected && (
              credentialInputLocked || projectLoadUnavailable
            ),
            onActivate: () => {
              if (selected) {
                onProjectsRevealRequested();
                return;
              }
              const projectLoadAccepted = commands.loadProjectsForCredential(
                facts.credentialId,
                facts.publicKeyFingerprint
              );
              if (!projectLoadAccepted) return;
              if (importOpen) {
                requestFocus("replace");
              } else {
                onProjectsRevealRequested();
              }
            }
          }}
          identityColor={principalIdentityColor(
            facts.principalRef,
            identityColorKey
          )}
          actions={(
            <>
              {selected && retryRemember ? (
                <ColumnSymbolButton
                  label={`Retry saving ${facts.principalRef}`}
                  symbol="↻"
                  busy={false}
                  disabled={activeCredentialPersistenceLocked}
                  onClick={commands.remember}
                />
              ) : null}
              <ColumnArmedSymbolButton
                label={`Forget ${facts.principalRef}`}
                confirmationLabel={`Confirm forget ${facts.principalRef}`}
                symbol="×"
                disabled={selected
                  ? activeCredentialPersistenceLocked
                  : identity.credentialChangeLocked}
                onConfirm={selected
                  ? commands.forget
                  : () => commands.removeRememberedCredential(
                      facts.credentialId,
                      facts.publicKeyFingerprint
                    )}
              />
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
        </InteractiveCard>
      ))}
      {loadingLabel === null ? null : (
        <ColumnStateIndicator kind="loading" label={loadingLabel} />
      )}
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
              className="column-credential__json-input"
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
    </div>
  );
});

function userLoadingLabel(
  identity: WorkspaceIdentitySnapshot,
  importing: boolean
): string | null {
  if (importing) return "Adding user.";
  switch (identity.persistence.status) {
    case "checking":
      return "Loading users.";
    case "saving":
      return "Saving user in this browser.";
    case "removing-saved-copy":
      return "Removing saved copy from this browser.";
    case "forgetting":
      return "Forgetting user.";
    default:
      return null;
  }
}
