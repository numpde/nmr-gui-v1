import { describe, expect, it } from "vitest";

import {
  matchesUserSigningIdentity,
  USER_SIGNING_IMPORT_CONTRACT
} from "../../../src/auth/user-signing-import-contract";

const DOCUMENT = {
  schema_id: "nmr.user.private_signing_credential.v1",
  principal_ref: "principal:user:alice-smith",
  credential_ref: "credential:user:alice-smith:initial",
  algorithm: "ed25519",
  public_key_spki_der_b64: "AQID",
  private_key_pkcs8_pem: "private key"
};

describe("user signing credential import contract", () => {
  it("projects generated identity facts and their user relationship", () => {
    expect(USER_SIGNING_IMPORT_CONTRACT).toMatchObject({
      algorithm: "ed25519",
      credentialRef: { maxLength: 128 },
      principalRef: { maxLength: 128 },
      schemaId: "nmr.user.private_signing_credential.v1"
    });
    expect(USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(
      "credential:user:alice-smith:initial"
    )).toBe(true);
    expect(USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(
      "credential:user:alice-smith:other"
    )).toBe(false);
    expect(matchesUserSigningIdentity({
      credentialRef: "credential:user:alice-smith:initial",
      principalRef: "principal:user:alice-smith"
    })).toBe(true);
    expect(matchesUserSigningIdentity({
      credentialRef: "credential:user:alice-smith:initial",
      principalRef: "principal:user:other-user"
    })).toBe(false);
    expect(USER_SIGNING_IMPORT_CONTRACT.consumedDocumentKeys)
      .not.toContain("profile");
    expect(Object.isFrozen(USER_SIGNING_IMPORT_CONTRACT)).toBe(true);
    expect(Object.isFrozen(USER_SIGNING_IMPORT_CONTRACT.credentialRef)).toBe(true);
    expect(Object.isFrozen(USER_SIGNING_IMPORT_CONTRACT.principalRef)).toBe(true);
    expect(Object.isFrozen(
      USER_SIGNING_IMPORT_CONTRACT.consumedDocumentKeys
    )).toBe(true);
  });

  it("validates every consumed field while allowing unconsumed metadata", () => {
    expect(USER_SIGNING_IMPORT_CONTRACT.validateDocument({
      ...DOCUMENT,
      profile: "future-profile",
      region: "future-region"
    })).toBe(true);
    expect(USER_SIGNING_IMPORT_CONTRACT.validateDocument({
      ...DOCUMENT,
      credential_ref: "credential:user:alice-smith:other"
    })).toBe(false);
    expect(USER_SIGNING_IMPORT_CONTRACT.validateDocument({
      ...DOCUMENT,
      public_key_spki_der_b64: "not canonical base64"
    })).toBe(false);
    const withoutPrincipal: Record<string, unknown> = { ...DOCUMENT };
    delete withoutPrincipal.principal_ref;
    expect(USER_SIGNING_IMPORT_CONTRACT.validateDocument(withoutPrincipal)).toBe(false);
  });
});
