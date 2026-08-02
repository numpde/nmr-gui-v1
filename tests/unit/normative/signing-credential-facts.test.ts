import { describe, expect, it } from "vitest";

import { isEd25519PublicKeyFingerprint } from "../../../src/auth/ed25519-key";
import type { AdmittedSigningCredential } from "../../../src/features/workspace/credential-session-controller";
import {
  signingCredentialFacts
} from "../../../src/features/workspace/signing-credential-facts";
import { CLIENT_SIGNING_CREDENTIAL_ID } from "../helpers/client-signing-credential";
import { principalRef } from "../helpers/public-api-refs";

const fingerprint = "A".repeat(43);
if (!isEd25519PublicKeyFingerprint(fingerprint)) {
  throw new Error("Invalid test Ed25519 public-key fingerprint fixture.");
}

describe("signingCredentialFacts", () => {
  it("copies only frozen public facts from the signing capability", () => {
    const ignoredDocumentKeys = ["profile"];
    const credential: AdmittedSigningCredential = {
      credentialId: CLIENT_SIGNING_CREDENTIAL_ID,
      ignoredDocumentKeys,
      principalRef: principalRef("principal:user:test-user"),
      signingKey: Object.freeze({}) as CryptoKey,
      publicKeyFingerprint: fingerprint
    };
    const facts = signingCredentialFacts(credential)!;

    expect(Object.keys(facts).sort()).toEqual([
      "credentialId",
      "ignoredDocumentKeys",
      "principalRef",
      "publicKeyFingerprint"
    ]);
    expect("signingKey" in facts).toBe(false);
    expect(Object.isFrozen(facts)).toBe(true);
    expect(Object.isFrozen(facts.ignoredDocumentKeys)).toBe(true);
    ignoredDocumentKeys.push("private_key");
    expect(facts.ignoredDocumentKeys).toEqual(["profile"]);
  });

  it("returns null when no credential is admitted", () => {
    expect(signingCredentialFacts(null)).toBeNull();
  });
});
