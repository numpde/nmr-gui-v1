import { describe, expect, it } from "vitest";

import type { CredentialImportWorkflow } from "../../../src/features/workspace/credential-import-workflow";
import type { CredentialPersistenceState } from "../../../src/features/workspace/credential-persistence-state";
import { isEd25519PublicKeyFingerprint } from "../../../src/auth/ed25519-key";
import {
  signingPanelModel
} from "../../../src/features/workspace/signing-panel-model";
import { principalRef } from "../helpers/public-api-refs";
import {
  CLIENT_SIGNING_CREDENTIAL_ID,
  CLIENT_SIGNING_JSON,
  credentialRef
} from "../helpers/client-signing-credential";
import type { SigningCredentialFacts } from "../../../src/features/workspace/signing-credential-facts";

const fingerprint = "A".repeat(43);
if (!isEd25519PublicKeyFingerprint(fingerprint)) {
  throw new Error("Invalid test Ed25519 public-key fingerprint fixture.");
}

const credential: SigningCredentialFacts = Object.freeze({
  credentialId: CLIENT_SIGNING_CREDENTIAL_ID,
  ignoredDocumentKeys: Object.freeze(["profile"]),
  principalRef: principalRef("principal:user:test-user"),
  publicKeyFingerprint: fingerprint
});
const persistenceTarget = Object.freeze({
  apiOrigin: "https://api.example.test",
  credentialId: credential.credentialId,
  publicKeyFingerprint: credential.publicKeyFingerprint
});

function model(
  persistence: CredentialPersistenceState,
  importWorkflow: CredentialImportWorkflow =
    { status: "closed" },
  currentCredential: SigningCredentialFacts | null = credential
) {
  return signingPanelModel({
    credential: currentCredential,
    rememberedCredentials: [],
    importWorkflow,
    persistence,
    credentialChangeLocked: false,
    credentialLockedBySignedMutation: false
  });
}

describe("signingPanelModel", () => {
  it("projects an empty checking session without inventing credential facts", () => {
    expect(model({ status: "checking" }, { status: "editing", draft: "" }, null))
      .toMatchObject({
        credential: null,
        importOpen: true,
        credentialStatus: "Checking this browser for a remembered credential.",
        persistenceLabel: undefined,
        importDraftSubmittable: false
      });
  });

  it("preserves the existing import prompt when a browser credential was not loaded", () => {
    expect(model(
      { status: "remembered-not-loaded" },
      { status: "editing", draft: "" },
      null
    )).toMatchObject({
      credential: null,
      credentialStatus: "Choose a JSON file or paste a credential.",
      persistenceLabel: undefined,
      importOpen: true
    });
  });

  it("projects empty editing, failed editing, and importing workflows", () => {
    expect(model(
      { status: "session-only" },
      { status: "editing", draft: CLIENT_SIGNING_JSON },
      null
    )).toMatchObject({
      credentialStatus: "Choose a JSON file or paste a credential.",
      credentialJsonDraft: CLIENT_SIGNING_JSON,
      importError: null,
      importDraftSubmittable: true,
      importing: false
    });
    expect(model(
      { status: "session-only" },
      { status: "editing", draft: CLIENT_SIGNING_JSON, error: "Import failed." }
    )).toMatchObject({
      importError: "Import failed.",
      importDraftSubmittable: true
    });
    expect(model(
      { status: "session-only" },
      { status: "importing", draft: CLIENT_SIGNING_JSON }
    )).toMatchObject({
      importing: true,
      credentialJsonDraft: CLIENT_SIGNING_JSON,
      importError: null,
      importDraftSubmittable: false
    });
  });

  it.each([
    [{ status: "checking" }, "Credential ready. Checking browser storage."],
    [{
      status: "saving",
      target: persistenceTarget,
      retryingRemember: false,
      browserValueWasRemembered: false,
      currentWasRemembered: false
    }, "Credential ready. Saving in this browser."],
    [{
      status: "removing-saved-copy",
      target: persistenceTarget,
      retryingRemember: false,
      browserValueWasRemembered: true,
      currentWasRemembered: true
    }, "Credential ready for this session. Removing its saved browser copy."],
    [{
      status: "forgetting",
      target: persistenceTarget,
      retryingRemember: false,
      browserValueWasRemembered: true,
      currentWasRemembered: true
    }, "Credential ready. Removing the saved browser copy."],
    [{ status: "session-only" }, "Credential ready for this session only."],
    [{ status: "remembered" }, "Credential ready and saved in this browser."],
    [
      { status: "remembered-not-loaded" },
      "Credential ready for this session. A credential is saved in this browser."
    ],
    [
      { status: "remembered-other-origin" },
      "Credential ready for this session. A credential is saved for another API origin."
    ],
    [
      { status: "another-credential-remembered" },
      "Credential ready for this session. A different credential is saved in this browser."
    ],
    [
      {
        status: "error",
        source: "mutation",
        message: "Browser storage failed."
      },
      "Credential ready for this session. Browser storage status is unknown."
    ]
  ] as const)("preserves the %s retention label", (persistence, label) => {
    expect(model(persistence).persistenceLabel).toBe(label);
  });

  it("projects retention actions from browser truth rather than UI guesses", () => {
    expect(model({ status: "remembered" })).toMatchObject({
      primaryRetentionAction: "remove-saved-copy"
    });
    expect(model({ status: "another-credential-remembered" })).toMatchObject({
      primaryRetentionAction: "remember"
    });
    expect(model({
      status: "error",
      source: "mutation",
      message: "Browser storage failed.",
      retry: "remove-saved-copy"
    })).toMatchObject({
      persistenceError: "Browser storage failed.",
      primaryRetentionAction: "remember"
    });
  });

  it("excludes the active credential from remembered replacement choices", () => {
    const otherCredential = Object.freeze({
      ...credential,
      credentialId: credentialRef("credential:user:key:v1:1d61c33b825add64525128956b177ace4409d33790c314edffbfeb59f19dbaa5"),
      principalRef: principalRef("principal:user:other")
    });
    expect(signingPanelModel({
      credential,
      rememberedCredentials: [credential, otherCredential],
      importWorkflow: { status: "closed" },
      persistence: { status: "remembered" },
      credentialChangeLocked: false,
      credentialLockedBySignedMutation: false
    }).rememberedCredentials).toEqual([otherCredential]);
  });

  it("projects busy operations and locks independently", () => {
    expect(signingPanelModel({
      credential,
      rememberedCredentials: [],
      importWorkflow: { status: "closed" },
      persistence: {
        status: "saving",
        target: persistenceTarget,
        retryingRemember: false,
        browserValueWasRemembered: false,
        currentWasRemembered: false
      },
      credentialChangeLocked: true,
      credentialLockedBySignedMutation: true
    })).toMatchObject({
      persistenceBusy: true,
      primaryRetentionAction: "remember",
      primaryRetentionBusy: true,
      forgetting: false,
      credentialChangeLocked: true,
      credentialLockedBySignedMutation: true
    });
    expect(model({
      status: "removing-saved-copy",
      target: persistenceTarget,
      retryingRemember: false,
      browserValueWasRemembered: true,
      currentWasRemembered: true
    })).toMatchObject({
      primaryRetentionAction: "remove-saved-copy",
      primaryRetentionBusy: true
    });
    expect(model({
      status: "forgetting",
      target: persistenceTarget,
      retryingRemember: false,
      browserValueWasRemembered: true,
      currentWasRemembered: true
    })).toMatchObject({ persistenceBusy: true, forgetting: true });
    expect(model({
      status: "removing-saved-copy",
      target: persistenceTarget,
      retryingRemember: false,
      browserValueWasRemembered: true,
      currentWasRemembered: false
    }, { status: "editing", draft: "" }, null)).toMatchObject({
      credentialStatus: "Removing the saved credential from this browser.",
      rememberedCredentialRemovalBusy: true
    });
  });
});
