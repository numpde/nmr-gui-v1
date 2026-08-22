import {
  credentialIsRemembered,
  persistenceIsBusy,
  type CredentialPersistenceState
} from "./credential-persistence-state";
import {
  credentialImportDraftForSubmission,
  credentialImportIsOpen
} from "./credential-import-workflow";
import type { CredentialImportWorkflow } from "./credential-import-workflow";
import {
  sameSigningCredentialIdentity,
  type SigningCredentialFacts
} from "./signing-credential-facts";

export type SigningPanelModelInput = Readonly<{
  credential: SigningCredentialFacts | null;
  rememberedCredentials: readonly SigningCredentialFacts[];
  importWorkflow: CredentialImportWorkflow;
  persistence: CredentialPersistenceState;
  credentialChangeLocked: boolean;
  credentialLockedBySignedMutation: boolean;
}>;

export type SigningPanelModel = Readonly<{
  credential: SigningCredentialFacts | null;
  rememberedCredentials: readonly SigningCredentialFacts[];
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
  primaryRetentionAction: "remember" | "remove-saved-copy";
  primaryRetentionBusy: boolean;
  rememberedCredentialRemovalBusy: boolean;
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
    case "removing-saved-copy":
      return "Credential ready for this session. Removing its saved browser copy.";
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
  rememberedCredentials,
  importWorkflow,
  persistence,
  credentialChangeLocked,
  credentialLockedBySignedMutation
}: SigningPanelModelInput): SigningPanelModel {
  const primaryRetentionAction = credentialIsRemembered(persistence)
    ? "remove-saved-copy"
    : "remember";
  return Object.freeze({
    credential,
    rememberedCredentials: Object.freeze(rememberedCredentials.filter(
      (remembered) => credential === null ||
        !sameSigningCredentialIdentity(remembered, credential)
    )),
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
        : persistence.status === "removing-saved-copy"
          ? "Removing the saved credential from this browser."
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
      : persistence.status === "removing-saved-copy",
    rememberedCredentialRemovalBusy:
      importWorkflow.status !== "closed" &&
      persistence.status === "removing-saved-copy",
    forgetting: persistence.status === "forgetting",
    credentialChangeLocked,
    credentialLockedBySignedMutation
  });
}
