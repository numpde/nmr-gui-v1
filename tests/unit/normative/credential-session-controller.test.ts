import { describe, expect, it } from "vitest";

import type { ImportedSigningCredential } from "../../../src/auth/client-signing-credential";
import {
  isEd25519PublicKeyFingerprint
} from "../../../src/auth/ed25519-key";
import type { PrincipalRef } from "../../../src/api/principal-ref";
import {
  createCredentialSessionController,
  credentialSessionRequestScope,
  type AdmittedSigningCredential
} from "../../../src/features/workspace/credential-session-controller";
import {
  CLIENT_SIGNING_CREDENTIAL_ID
} from "../helpers/client-signing-credential";

const signingKey = Object.freeze({}) as CryptoKey;

function publicKeyFingerprint() {
  const value = "A".repeat(43);
  if (!isEd25519PublicKeyFingerprint(value)) {
    throw new Error("Invalid test Ed25519 public-key fingerprint fixture.");
  }
  return value;
}

function imported(
  principalRef = "principal:user:test-user"
): ImportedSigningCredential {
  return Object.freeze({
    credentialId: CLIENT_SIGNING_CREDENTIAL_ID,
    ignoredDocumentKeys: Object.freeze(["profile"]),
    principalRef,
    signingKey,
    publicKeyFingerprint: publicKeyFingerprint()
  });
}

function installCredential() {
  const controller = createCredentialSessionController();
  const attempt = controller.beginImport("credential-json")!;
  const change = controller.completeImport(attempt, imported())!;
  return { controller, credential: change.credential! };
}

describe("CredentialSessionController", () => {
  it("starts with one empty open import session", () => {
    const controller = createCredentialSessionController();
    expect(controller.read()).toEqual({
      credential: null,
      revision: 0,
      importWorkflow: { status: "editing", draft: "" }
    });
    expect(controller.importIsOpen()).toBe(true);
    expect(controller.draftForSubmission()).toBeUndefined();
  });

  it("opens replacement only from closed and clears editing errors", () => {
    const { controller } = installCredential();
    expect(controller.openImport()).toEqual({ status: "editing", draft: "" });
    expect(controller.openImport()).toBeUndefined();
    controller.rejectOpenImport("Invalid credential.");
    expect(controller.editImportDraft("replacement")).toEqual({
      status: "editing",
      draft: "replacement"
    });
    expect(controller.draftForSubmission()).toBe("replacement");
  });

  it("installs one branded credential and advances revision atomically", () => {
    const controller = createCredentialSessionController();
    const source = imported();
    const attempt = controller.beginImport("credential-json")!;
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const change = controller.completeImport(attempt, source)!;
    const admittedPrincipal: PrincipalRef = change.credential!.principalRef;

    expect(change).toMatchObject({
      reason: "manual-import",
      previousCredential: null,
      revision: 1
    });
    expect(admittedPrincipal).toBe(source.principalRef);
    expect(change.credential?.signingKey).toBe(source.signingKey);
    expect(change.credential?.ignoredDocumentKeys)
      .toBe(source.ignoredDocumentKeys);
    expect(Object.isFrozen(change.credential)).toBe(true);
    expect(controller.read()).toEqual({
      credential: change.credential,
      revision: 1,
      importWorkflow: { status: "closed" }
    });
    expect(notifications).toBe(1);
  });

  it("rejects an invalid imported principal before changing session state", () => {
    const controller = createCredentialSessionController();
    const attempt = controller.beginImport("credential-json")!;
    const before = controller.read();
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(() => controller.completeImport(
      attempt,
      imported("not-a-principal")
    )).toThrow("must match the API PrincipalRef contract");
    expect(controller.read()).toBe(before);
    expect(controller.ownsImport(attempt)).toBe(true);
    expect(notifications).toBe(0);
  });

  it("makes stale and superseded import settlement inert", () => {
    const controller = createCredentialSessionController();
    const first = controller.beginImport("first")!;
    const second = controller.beginImport("second")!;
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.ownsImport(first)).toBe(false);
    expect(controller.completeImport(first, imported())).toBeUndefined();
    expect(controller.failImport(first, "stale")).toBeUndefined();
    expect(notifications).toBe(0);
    expect(controller.ownsImport(second)).toBe(true);
  });

  it("keeps exact file-stage authority while replacing its draft", () => {
    const controller = createCredentialSessionController();
    const attempt = controller.beginImport("")!;

    expect(controller.replaceImportDraft(attempt, "file-json")).toEqual({
      status: "importing",
      draft: "file-json"
    });
    expect(controller.ownsImport(attempt)).toBe(true);
    expect(controller.rejectImport(attempt, "Too large.")).toEqual({
      status: "editing",
      draft: "",
      error: "Too large."
    });
    expect(controller.ownsImport(attempt)).toBe(false);
  });

  it("distinguishes rejected empty drafts from failed submitted drafts", () => {
    const rejected = createCredentialSessionController();
    rejected.rejectOpenImport("Too large.");
    expect(rejected.read().importWorkflow).toEqual({
      status: "editing",
      draft: "",
      error: "Too large."
    });

    const failed = createCredentialSessionController();
    const attempt = failed.beginImport("submitted")!;
    expect(failed.failImport(attempt, "Invalid JSON.")).toEqual({
      status: "editing",
      draft: "submitted",
      error: "Invalid JSON."
    });
  });

  it("cancels to the credential-appropriate workflow and stales attempts", () => {
    const empty = createCredentialSessionController();
    const emptyAttempt = empty.beginImport("pending")!;
    expect(empty.cancelImport()).toEqual({ status: "editing", draft: "" });
    expect(empty.ownsImport(emptyAttempt)).toBe(false);

    const { controller } = installCredential();
    controller.openImport();
    const replacement = controller.beginImport("replacement")!;
    expect(controller.cancelImport()).toEqual({ status: "closed" });
    expect(controller.ownsImport(replacement)).toBe(false);
    expect(controller.cancelImport()).toBeUndefined();
  });

  it("abandons non-abortable import settlement without publication", () => {
    const controller = createCredentialSessionController();
    const attempt = controller.beginImport("pending")!;
    let notifications = 0;
    controller.subscribe(() => notifications++);
    controller.abandonActiveImport();

    expect(controller.completeImport(attempt, imported())).toBeUndefined();
    expect(controller.failImport(attempt, "late")).toBeUndefined();
    expect(notifications).toBe(0);
  });

  it("restores only into an empty session without an explicit import", () => {
    const controller = createCredentialSessionController();
    let notifications = 0;
    controller.subscribe(() => notifications++);
    const restored = controller.installRestoredCredential(imported())!;
    expect(restored).toMatchObject({
      reason: "browser-restore",
      previousCredential: null,
      revision: 1
    });
    expect(controller.read().importWorkflow).toEqual({ status: "closed" });
    expect(notifications).toBe(1);
    expect(controller.installRestoredCredential(imported())).toBeUndefined();

    const importing = createCredentialSessionController();
    importing.beginImport("explicit");
    expect(importing.installRestoredCredential(imported())).toBeUndefined();

    const edited = createCredentialSessionController();
    edited.editImportDraft("explicit draft");
    expect(edited.installRestoredCredential(imported())).toBeUndefined();
    expect(edited.read().importWorkflow).toEqual({
      status: "editing",
      draft: "explicit draft"
    });

    const rejected = createCredentialSessionController();
    rejected.rejectOpenImport("Explicit input is invalid.");
    expect(rejected.installRestoredCredential(imported())).toBeUndefined();
    expect(rejected.read().importWorkflow).toEqual({
      status: "editing",
      draft: "",
      error: "Explicit input is invalid."
    });
  });

  it("forgets only the exact credential after durable admission", () => {
    const { controller, credential } = installCredential();
    const stale: AdmittedSigningCredential = Object.freeze({ ...credential });
    let notifications = 0;
    controller.subscribe(() => notifications++);

    expect(controller.forgetCredential(stale)).toBeUndefined();
    expect(notifications).toBe(0);
    expect(controller.forgetCredential(credential)).toMatchObject({
      reason: "forget",
      previousCredential: credential,
      credential: null,
      revision: 2
    });
    expect(controller.read()).toEqual({
      credential: null,
      revision: 2,
      importWorkflow: { status: "editing", draft: "" }
    });
    expect(notifications).toBe(1);
  });

  it("advances revision when the same credential is imported again", () => {
    const source = imported();
    const controller = createCredentialSessionController();
    const first = controller.beginImport("first")!;
    controller.completeImport(first, source);
    controller.openImport();
    const second = controller.beginImport("second")!;
    const change = controller.completeImport(second, source)!;
    expect(change.revision).toBe(2);
    expect(change.previousCredential).not.toBeNull();
  });

  it("rejects invalid or exhausted session revisions", () => {
    const initial = createCredentialSessionController().read();
    expect(() => createCredentialSessionController({
      ...initial,
      revision: -1
    })).toThrow("must be a non-negative safe integer");
    expect(() => createCredentialSessionController({
      ...initial,
      revision: Number.MAX_SAFE_INTEGER + 1
    })).toThrow("must be a non-negative safe integer");

    const exhausted = createCredentialSessionController({
      ...initial,
      revision: Number.MAX_SAFE_INTEGER
    });
    const attempt = exhausted.beginImport("credential-json")!;
    expect(() => exhausted.completeImport(attempt, imported()))
      .toThrow("Credential-session revision is exhausted");
    expect(exhausted.ownsImport(attempt)).toBe(true);
  });

  it("projects one branded request scope from the compound snapshot", () => {
    const { controller } = installCredential();
    const state = controller.read();
    const pureScope = credentialSessionRequestScope(
      state,
      "https://api.example.test"
    )!;
    const queriedScope = controller.requestScope(
      "https://api.example.test"
    )!;
    const principal: PrincipalRef = queriedScope.principalRef;

    expect(principal).toBe(state.credential?.principalRef);
    expect(queriedScope).toEqual(pureScope);
    expect(queriedScope).toMatchObject({
      apiOrigin: "https://api.example.test",
      credentialRevision: 1
    });
  });

  it("does not expose generic state mutation", () => {
    const controller = createCredentialSessionController();
    expect("publish" in controller).toBe(false);
    expect("revise" in controller).toBe(false);
  });
});
