import { isLegacySigningCredentialRef } from "../../auth/user-signing-import-contract";
import { CredentialInvitationCard } from "./CredentialInvitationCard";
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
import { CREDENTIAL_JSON_IMPORT_HINT } from "./credential-input-hints";
import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import { InteractiveCard } from "./InteractiveCard";
import { SymbolButton } from "../../ui/SymbolButton";
import { principalIdentityColor } from "../../ui/identity-color";
import { DetailFacts } from "../../ui/DetailFacts";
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
  const loadingLabel = userLoadingLabel(identity);
  const credentialInputLocked = importing || identity.credentialChangeLocked;
  const activeCredentialPersistenceLocked =
    identity.credentialChangeLocked || importOpen;
  const persistenceOperation = identity.persistence.status === "saving" ||
      identity.persistence.status === "removing-saved-copy" ||
      identity.persistence.status === "forgetting"
    ? identity.persistence
    : null;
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
              const projectLoadAccepted = commands.loadProjectsForCredential(
                facts.credentialId,
                facts.publicKeyFingerprint
              );
              if (!projectLoadAccepted) return;
              if (!selected && importOpen) {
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
              {selected && (retryRemember ||
                persistenceOperation?.status === "saving" &&
                persistenceOperation.retryingRemember &&
                sameSigningCredentialIdentity(
                  persistenceOperation.target,
                  facts
                )) ? (
                  <SymbolButton
                    label={`Retry saving ${facts.principalRef}`}
                    symbol="↻"
                    busy={persistenceOperation?.status === "saving"}
                    disabled={activeCredentialPersistenceLocked}
                    onClick={commands.remember}
                  />
              ) : null}
              <ArmedDestructiveAction
                label={`Forget ${facts.principalRef}`}
                confirmationLabel={`Confirm forget ${facts.principalRef}`}
                symbol="×"
                busy={persistenceOperation !== null &&
                  sameSigningCredentialIdentity(
                    persistenceOperation.target,
                    facts
                  ) &&
                  persistenceOperation.status !== "saving"}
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
          heading={(
            <strong>
              <ColumnOpaqueIdentifier
                value={facts.principalRef}
                label="principal reference"
                copy="always"
              />
            </strong>
          )}
        >
          <DetailFacts>
            <dt>{isLegacySigningCredentialRef(facts.credentialId) ? "Credential (v1)" : "Credential"}</dt>
            <dd>
              <ColumnOpaqueIdentifier
                value={facts.credentialId}
                label="credential ID"
                copy="always"
              />
            </dd>
          </DetailFacts>
        </InteractiveCard>
      ))}
      <CredentialInvitationCard identity={identity} commands={commands} />
      {loadingLabel === null ? null : (
        <ColumnStateIndicator kind="loading" label={loadingLabel} />
      )}
      {projectLoadUnavailable ? (
        <p role="alert">Signed requests require an HTTPS API origin.</p>
      ) : null}
      {identity.persistence.status === "error" &&
      identity.persistence.source === "read" ? (
        <p role="alert">{identity.persistence.message}</p>
      ) : null}
      {identity.invitation && identity.invitation.status !== "closed" || credential !== null && !importOpen ? null : (
        <>
          <input
            ref={fileInputRef}
            type="file"
            hidden
            aria-label="Credential file"
            accept="application/json,.json"
            disabled={credentialInputLocked}
            onChange={(event) => {
              commands.selectFile(event.currentTarget.files?.[0]);
            }}
          />
          <label className="column-workspace__field">
            <span>Use a credential</span>
            <textarea
              className="column-credential__json-input"
              placeholder={CREDENTIAL_JSON_IMPORT_HINT}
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
            <SymbolButton
              label="Import credential file"
              symbol={<svg viewBox="0 0 24 24"><path d="M14 2H6v20h12V6zM14 2v4h4M12 18v-8m-3 3 3-3 3 3" /></svg>}
              disabled={credentialInputLocked}
              busy={false}
              onClick={() => fileInputRef.current?.click()}
            />
            <SymbolButton
              label="Import"
              symbol="↑"
              disabled={
                identity.credentialChangeLocked ||
                credentialImportDraftForSubmission(workflow) === undefined
              }
              aria-busy={importing || undefined}
              busy={false}
              onClick={commands.importDraft}
            />
            {credential !== null || importing ? (
              <SymbolButton
                label="Cancel"
                symbol="×"
                disabled={identity.credentialChangeLocked}
                busy={false}
                onClick={commands.cancelImport}
              />
            ) : null}
          </div>
          {workflow.status === "editing" && workflow.error !== undefined ? (
            <p role="alert">{workflow.error}</p>
          ) : null}
        </>
      )}
    </div>
  );
});

function userLoadingLabel(
  identity: WorkspaceIdentitySnapshot
): string | null {
  switch (identity.persistence.status) {
    case "checking":
      return "Loading users.";
    default:
      return null;
  }
}
