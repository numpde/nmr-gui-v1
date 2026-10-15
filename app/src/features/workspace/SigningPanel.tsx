import { SymbolButton } from "../../ui/SymbolButton";
import {
  forwardRef,
  useRef,
  useState
} from "react";

import { PreviewFacts } from "./PreviewFacts";
import type { SigningPanelModel } from "./signing-panel-model";
import type { SigningCredentialFacts } from "./signing-credential-facts";
import type {
  CredentialImportViewHandle
} from "./credential-import-view";
import { useCredentialImportViewHandle } from "./use-credential-import-view-handle";

import { CREDENTIAL_JSON_IMPORT_HINT } from "./credential-input-hints";

function rememberedCredentialValue(credential: SigningCredentialFacts): string {
  return `${credential.credentialId}\n${credential.publicKeyFingerprint}`;
}

export type SigningPanelActions = Readonly<{
  onRemember: () => void;
  onRemoveSavedCopy: () => void;
  onUseRememberedCredential: (
    credentialId: SigningCredentialFacts["credentialId"],
    publicKeyFingerprint: SigningCredentialFacts["publicKeyFingerprint"]
  ) => boolean;
  onRemoveRememberedCredential: (
    credentialId: SigningCredentialFacts["credentialId"],
    publicKeyFingerprint: SigningCredentialFacts["publicKeyFingerprint"]
  ) => void;
  onBeginReplacement: () => void;
  onForget: () => void;
  onFileSelected: (file: File | undefined) => void;
  onDraftChanged: (value: string) => void;
  onCredentialTextPasted: (value: string) => boolean;
  onImportDraft: () => void;
  onCancelImport: () => void;
}>;

export type SigningPanelProps = Readonly<{
  model: SigningPanelModel;
  actions: SigningPanelActions;
}>;

export const SigningPanel = forwardRef<
  CredentialImportViewHandle,
  SigningPanelProps
>(function SigningPanel({ model, actions }, ref) {
  const replaceButtonRef = useRef<HTMLButtonElement>(null);
  const [rememberedSelection, setRememberedSelection] = useState<string | null>(
    null
  );
  const {
    fileInputRef,
    pasteInputRef,
    requestFocus
  } = useCredentialImportViewHandle({
    closedActionRef: replaceButtonRef,
    focusBlocked: model.importing || model.persistenceBusy,
    importOpen: model.importOpen,
    ref
  });

  const {
    credential,
    rememberedCredentials,
    importOpen,
    importing,
    credentialJsonDraft,
    importError,
    importDraftSubmittable,
    credentialStatus,
    persistenceLabel,
    persistenceError,
    persistenceConflict,
    persistenceBusy,
    primaryRetentionAction,
    primaryRetentionBusy,
    rememberedCredentialRemovalBusy,
    forgetting,
    credentialChangeLocked,
    credentialLockedBySignedMutation
  } = model;
  const selectedRememberedCredential = rememberedCredentials.find(
    (remembered) => rememberedCredentialValue(remembered) === rememberedSelection
  ) ?? rememberedCredentials[0];

  return (
    <section
      className="workspace-panel"
      aria-label="Signing"
      aria-busy={importing || persistenceBusy}
      aria-describedby={importError === null ? undefined : "credential-import-error"}
    >
      <div className="workspace-panel-heading">
        <h3>Signing</h3>
        {credentialStatus === undefined ? null : (
          <p className="credential-status" role="status">
            {credentialStatus}
          </p>
        )}
        {credential === null ? null : (
          <PreviewFacts facts={[
            { label: "Principal", value: credential.principalRef },
            { label: "Status", value: persistenceLabel },
            { label: "ID", value: credential.credentialId },
            {
              label: "Public key fingerprint",
              value: credential.publicKeyFingerprint
            },
            ...(credential.ignoredDocumentKeys.length > 0
              ? [{
                  label: "Ignored fields",
                  value: credential.ignoredDocumentKeys.join(", ")
                }]
              : [])
          ]} />
        )}
      </div>
      {credential === null || importOpen ? null : (
        <>
          <div className="credential-actions">
            <SymbolButton
              label={primaryRetentionAction === "remember"
                ? "Remember in this browser"
                : "Remove saved copy"}
              symbol={primaryRetentionAction === "remember" ? "✓" : "×"}
              className={primaryRetentionAction === "remember"
                ? "primary-button"
                : "secondary-button"}
              disabled={credentialChangeLocked}
              aria-busy={primaryRetentionBusy}
              busy={false}
              onClick={primaryRetentionAction === "remember"
                ? actions.onRemember
                : actions.onRemoveSavedCopy}
            />
            <SymbolButton
              label="Replace"
              symbol="↔"
              className="secondary-button"
              ref={replaceButtonRef}
              disabled={credentialChangeLocked}
              aria-describedby={credentialLockedBySignedMutation
                ? "credential-change-lock"
                : undefined}
              busy={false}
              onClick={actions.onBeginReplacement}
            />
            <SymbolButton
              label="Forget"
              symbol="×"
              className="secondary-button"
              disabled={credentialChangeLocked}
              aria-describedby={credentialLockedBySignedMutation
                ? "credential-change-lock"
                : undefined}
              aria-busy={forgetting}
              busy={false}
              onClick={actions.onForget}
            />
          </div>
          {credentialLockedBySignedMutation ? (
            <p id="credential-change-lock" className="credential-status">
              Finish or resolve the current Job change before replacing
              or forgetting its signing credential.
            </p>
          ) : null}
        </>
      )}
      {credential === null || importOpen ? (
        <>
          {rememberedCredentials.length === 0 ? null : (
            <div className="remembered-credential-choice">
              {rememberedCredentials.length === 1 ? (
                <div className="field">
                  <span>Saved credential</span>
                  <strong>
                    {rememberedCredentials[0]!.principalRef}
                    {" — "}
                    {rememberedCredentials[0]!.credentialId}
                  </strong>
                </div>
              ) : (
                <label className="field" htmlFor="remembered-credential">
                  <span>Saved credential</span>
                  <select
                    id="remembered-credential"
                    value={selectedRememberedCredential === undefined
                      ? ""
                      : rememberedCredentialValue(selectedRememberedCredential)}
                    onChange={(event) => {
                      setRememberedSelection(event.currentTarget.value);
                    }}
                    disabled={credentialChangeLocked}
                  >
                    {rememberedCredentials.map((remembered) => (
                      <option
                        key={rememberedCredentialValue(remembered)}
                        value={rememberedCredentialValue(remembered)}
                      >
                        {remembered.principalRef} — {remembered.credentialId}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="credential-actions">
                <SymbolButton
                  label="Use"
                  symbol="✓"
                  className="primary-button"
                  disabled={credentialChangeLocked}
                  busy={false}
                  onClick={() => {
                    if (selectedRememberedCredential !== undefined) {
                      const selected = actions.onUseRememberedCredential(
                        selectedRememberedCredential.credentialId,
                        selectedRememberedCredential.publicKeyFingerprint
                      );
                      if (selected) requestFocus("replace");
                    }
                  }}
                />
                <SymbolButton
                  label="Remove saved copy"
                  symbol="×"
                  className="secondary-button"
                  disabled={credentialChangeLocked}
                  aria-busy={rememberedCredentialRemovalBusy}
                  busy={false}
                  onClick={() => {
                    if (selectedRememberedCredential !== undefined) {
                      actions.onRemoveRememberedCredential(
                        selectedRememberedCredential.credentialId,
                        selectedRememberedCredential.publicKeyFingerprint
                      );
                    }
                  }}
                />
              </div>
            </div>
          )}
          <label className="field" htmlFor="credential-file">
            <span>API user signing credential JSON</span>
            <input
              id="credential-file"
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(event) => {
                actions.onFileSelected(event.currentTarget.files?.[0]);
              }}
              disabled={importing || credentialChangeLocked}
            />
          </label>
          <div className="paste-import">
            <label className="preview-block" htmlFor="credential-json">
              <span>Use a credential</span>
              <textarea
                id="credential-json"
                ref={pasteInputRef}
                autoComplete="off"
                placeholder={CREDENTIAL_JSON_IMPORT_HINT}
                value={credentialJsonDraft}
                onChange={(event) => {
                  actions.onDraftChanged(event.currentTarget.value);
                }}
                onPaste={(event) => {
                  const handled = actions.onCredentialTextPasted(
                    event.clipboardData.getData("text/plain")
                  );
                  if (handled) event.preventDefault();
                }}
                disabled={importing || credentialChangeLocked}
              />
            </label>
            <div className="credential-actions">
              <SymbolButton
                label="Import typed JSON"
                symbol="↑"
                className="primary-button"
                disabled={
                  importing ||
                  credentialChangeLocked ||
                  !importDraftSubmittable
                }
                aria-busy={importing}
                busy={false}
                onClick={actions.onImportDraft}
              />
              {credential !== null || importing ? (
                <SymbolButton
                  label="Cancel"
                  symbol="×"
                  className="secondary-button"
                  disabled={credentialChangeLocked}
                  busy={false}
                  onClick={actions.onCancelImport}
                />
              ) : null}
            </div>
          </div>
        </>
      ) : null}
      {persistenceError === null ? null : (
        <p className="message-error" role="alert">
          {persistenceError}
        </p>
      )}
      {persistenceConflict === null ? null : (
        <p className="message-warning" role="alert">
          {persistenceConflict}
        </p>
      )}
      {importError === null ? null : (
        <p
          id="credential-import-error"
          className="message-error credential-import-message"
          role="alert"
        >
          {importError}
        </p>
      )}
    </section>
  );
});
