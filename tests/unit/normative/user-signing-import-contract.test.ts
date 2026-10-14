import { describe, expect, it } from "vitest";

import {
  matchesUserSigningIdentity,
  USER_SIGNING_IMPORT_CONTRACT
} from "../../../src/auth/user-signing-import-contract";

const DOCUMENT = {
  schema_id: "nmr.user.private_signing_credential.v2",
  principal_ref: "principal:user:alice-smith",
  credential_ref: "credential:user:key:v1:5cd237fa97d79f829d28e19994be7caff93731f49c8029d62400ef2570ab2754",
  algorithm: "ed25519",
  public_key_spki_der_b64: "AQID",
  private_key_pkcs8_pem: "private key"
};

describe("user signing credential import contract", () => {
  it("validates independent principal and key identities from the v2 schema", () => {
    expect(USER_SIGNING_IMPORT_CONTRACT).toMatchObject({
      algorithm: "ed25519",
      credentialRef: { maxLength: 128 },
      principalRef: { maxLength: 128 },
      schemaId: "nmr.user.private_signing_credential.v2"
    });
    expect(USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(
      "credential:user:key:v1:5cd237fa97d79f829d28e19994be7caff93731f49c8029d62400ef2570ab2754"
    )).toBe(true);
    expect(USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(
      "credential:user:alice-smith:other"
    )).toBe(false);
    expect(matchesUserSigningIdentity({
      credentialRef: "credential:user:key:v1:5cd237fa97d79f829d28e19994be7caff93731f49c8029d62400ef2570ab2754",
      principalRef: "principal:user:alice-smith"
    })).toBe(true);
    expect(matchesUserSigningIdentity({
      credentialRef: "credential:user:key:v1:5cd237fa97d79f829d28e19994be7caff93731f49c8029d62400ef2570ab2754",
      principalRef: "principal:user:other-user"
    })).toBe(true);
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
