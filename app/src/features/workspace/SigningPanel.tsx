import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from "react";

import { PreviewFacts } from "./PreviewFacts";
import type { SigningPanelModel } from "./signing-panel-model";

const CREDENTIAL_JSON_IMPORT_HINT = "Paste credential JSON";

export type SigningPanelFocusTarget = "paste" | "replace";

export type SigningPanelHandle = Readonly<{
  resetFileInput: () => void;
  requestFocus: (target: SigningPanelFocusTarget) => void;
}>;

export type SigningPanelActions = Readonly<{
  onRemember: () => void;
  onKeepSessionOnly: () => void;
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
  SigningPanelHandle,
  SigningPanelProps
>(function SigningPanel({ model, actions }, ref) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pasteInputRef = useRef<HTMLTextAreaElement>(null);
  const replaceButtonRef = useRef<HTMLButtonElement>(null);
  const pendingFocusRef = useRef<SigningPanelFocusTarget | null>("paste");
  const [focusRequestRevision, setFocusRequestRevision] = useState(0);

  useImperativeHandle(ref, () => ({
    resetFileInput() {
      if (fileInputRef.current !== null) fileInputRef.current.value = "";
    },
    requestFocus(target) {
      pendingFocusRef.current = target;
      setFocusRequestRevision((current) => current + 1);
    }
  }), []);

  useEffect(() => {
    if (
      model.importing ||
      model.persistenceBusy ||
      model.credentialChangeLocked
    ) return;
    const target = pendingFocusRef.current;
    if (target === null) return;
    const element = target === "paste"
      ? pasteInputRef.current
      : replaceButtonRef.current;
    if (element === null) return;
    element.focus();
    if (document.activeElement === element) pendingFocusRef.current = null;
  }, [
    focusRequestRevision,
    model.credentialChangeLocked,
    model.importOpen,
    model.importing,
    model.persistenceBusy
  ]);

  const {
    credential,
    importOpen,
    importing,
    credentialJsonDraft,
    importError,
    importDraftSubmittable,
    credentialStatus,
    persistenceLabel,
    persistenceError,
    persistenceConflict,
    primaryRetentionAction,
    primaryRetentionBusy,
    showAdditionalKeepSessionOnly,
    additionalKeepSessionOnlyBusy,
    forgetting,
    credentialChangeLocked,
    credentialLockedBySignedMutation
  } = model;

  return (
    <section
      className="workspace-panel"
      aria-label="Signing"
      aria-busy={importing}
      aria-describedby={importError === null ? undefined : "credential-import-error"}
    >
      <h3>Signing</h3>
      {credentialStatus === undefined ? null : (
        <p className="credential-status" role="status">
          {credentialStatus}
        </p>
      )}
      {credential !== null ? (
        <>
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
          {!importOpen ? (
            <>
              <div className="credential-actions">
                <button
                  type="button"
                  className={primaryRetentionAction === "remember"
                    ? "primary-button"
                    : "secondary-button"}
                  onClick={primaryRetentionAction === "remember"
                    ? actions.onRemember
                    : actions.onKeepSessionOnly}
                  disabled={credentialChangeLocked}
                  aria-busy={primaryRetentionBusy}
                >
                  {primaryRetentionAction === "remember"
                    ? "Remember in this browser"
                    : "Keep session-only"}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  ref={replaceButtonRef}
                  onClick={actions.onBeginReplacement}
                  disabled={credentialChangeLocked}
                  aria-describedby={credentialLockedBySignedMutation
                    ? "credential-change-lock"
                    : undefined}
                >
                  Replace
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={actions.onForget}
                  disabled={credentialChangeLocked}
                  aria-busy={forgetting}
                  aria-describedby={credentialLockedBySignedMutation
                    ? "credential-change-lock"
                    : undefined}
                >
                  Forget
                </button>
                {showAdditionalKeepSessionOnly ? (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={actions.onKeepSessionOnly}
                    disabled={credentialChangeLocked}
                    aria-busy={additionalKeepSessionOnlyBusy}
                  >
                    Keep session-only
                  </button>
                ) : null}
              </div>
              {credentialLockedBySignedMutation ? (
                <p id="credential-change-lock" className="credential-status">
                  Finish or resolve the current Job change before replacing
                  or forgetting its signing credential.
                </p>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
      {credential === null || importOpen ? (
        <>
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
              <span>Credential JSON</span>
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
              <button
                type="button"
                className="primary-button"
                onClick={actions.onImportDraft}
                disabled={
                  importing ||
                  credentialChangeLocked ||
                  !importDraftSubmittable
                }
                aria-busy={importing}
              >
                Import typed JSON
              </button>
              {credential !== null || importing ? (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={actions.onCancelImport}
                  disabled={credentialChangeLocked}
                >
                  Cancel
                </button>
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
