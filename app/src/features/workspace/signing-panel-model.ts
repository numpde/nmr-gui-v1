import {
  browserValueIsRemembered,
  credentialIsRemembered,
  persistenceIsBusy,
  type CredentialPersistenceState
} from "./credential-persistence-state";
import {
  credentialImportDraftForSubmission,
  credentialImportIsOpen
} from "./credential-import-workflow";
import type { CredentialImportWorkflow } from "./credential-import-workflow";
import type { SigningCredentialFacts } from "./signing-credential-facts";

export type SigningPanelModelInput = Readonly<{
  credential: SigningCredentialFacts | null;
  importWorkflow: CredentialImportWorkflow;
  persistence: CredentialPersistenceState;
  credentialChangeLocked: boolean;
  credentialLockedBySignedMutation: boolean;
}>;

export type SigningPanelModel = Readonly<{
  credential: SigningCredentialFacts | null;
  importOpen: boolean;
  importing: boolean;
  credentialJsonDraft: string;
  importError: string | null;
  importDraftSubmittable: boolean;
  credentialStatus: string | undefined;
  persistenceLabel: string | undefined;
  persistenceError: string | null;
  persistenceConflict: string | null;
  persistenceBusy: boolean;
  primaryRetentionAction: "remember" | "keep-session-only";
  primaryRetentionBusy: boolean;
  showAdditionalKeepSessionOnly: boolean;
  additionalKeepSessionOnlyBusy: boolean;
  forgetting: boolean;
  credentialChangeLocked: boolean;
  credentialLockedBySignedMutation: boolean;
}>;

function persistenceLabel(
  state: CredentialPersistenceState
): string {
  switch (state.status) {
    case "checking":
      return "Credential ready. Checking browser storage.";
    case "saving":
      return "Credential ready. Saving in this browser.";
    case "keeping-session-only":
      return "Credential ready for this session. Removing the saved browser copy.";
    case "forgetting":
      return "Credential ready. Removing the saved browser copy.";
    case "remembered":
      return "Credential ready and saved in this browser.";
    case "remembered-not-loaded":
      return "Credential ready for this session. A credential is saved in this browser.";
    case "remembered-other-origin":
      return "Credential ready for this session. A credential is saved for another API origin.";
    case "another-credential-remembered":
      return "Credential ready for this session. A different credential is saved in this browser.";
    case "error":
      return "Credential ready for this session. Browser storage status is unknown.";
    case "session-only":
      return "Credential ready for this session only.";
  }
}

export function signingPanelModel({
  credential,
  importWorkflow,
  persistence,
  credentialChangeLocked,
  credentialLockedBySignedMutation
}: SigningPanelModelInput): SigningPanelModel {
  const primaryRetentionAction = credentialIsRemembered(persistence)
    ? "keep-session-only"
    : "remember";
  const canKeepSessionOnly = browserValueIsRemembered(persistence) ||
    (persistence.status === "error" &&
      persistence.retry === "keep-session-only");

  return Object.freeze({
    credential,
    importOpen: credentialImportIsOpen(importWorkflow),
    importing: importWorkflow.status === "importing",
    credentialJsonDraft: importWorkflow.status === "closed"
      ? ""
      : importWorkflow.draft,
    importError: importWorkflow.status === "editing"
      ? importWorkflow.error ?? null
      : null,
    importDraftSubmittable:
      credentialImportDraftForSubmission(importWorkflow) !== undefined,
    credentialStatus: credential === null
      ? persistence.status === "checking"
        ? "Checking this browser for a remembered credential."
        : "Choose a JSON file or paste a credential."
      : undefined,
    persistenceLabel: credential === null
      ? undefined
      : persistenceLabel(persistence),
    persistenceError: persistence.status === "error"
      ? persistence.message
      : null,
    persistenceConflict: "conflict" in persistence
      ? persistence.conflict ?? null
      : null,
    persistenceBusy: persistenceIsBusy(persistence),
    primaryRetentionAction,
    primaryRetentionBusy: primaryRetentionAction === "remember"
      ? persistence.status === "saving"
      : persistence.status === "keeping-session-only",
    showAdditionalKeepSessionOnly:
      canKeepSessionOnly && primaryRetentionAction !== "keep-session-only",
    additionalKeepSessionOnlyBusy:
      persistence.status === "keeping-session-only",
    forgetting: persistence.status === "forgetting",
    credentialChangeLocked,
    credentialLockedBySignedMutation
  });
}
