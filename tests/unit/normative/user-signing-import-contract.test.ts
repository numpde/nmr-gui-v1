import { describe, expect, it } from "vitest";

import userSigningSchema from "../../../../api-contract/user_private_signing.v1.schema.json";
import {
  matchesUserSigningIdentity,
  principalRefForCredentialRef,
  readUserSigningImportContract,
  USER_SIGNING_IMPORT_CONTRACT
} from "../../../src/auth/user-signing-import-contract";

describe("user signing credential import contract", () => {
  it("projects the consumed API constraints and user identity relationship", () => {
    const aliceCredentialRef = "credential:user:alice-smith:initial";
    expect(USER_SIGNING_IMPORT_CONTRACT).toMatchObject({
      algorithm: "ed25519",
      credentialRef: {
        maxLength: 128,
        pattern: userSigningSchema.properties.credential_ref.pattern
      },
      principalRef: {
        maxLength: 128,
        pattern: userSigningSchema.properties.principal_ref.pattern
      },
      schemaId: "nmr.user.private_signing_credential.v1"
    });
    if (!USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(aliceCredentialRef)) {
      throw new Error("Test credential must satisfy the import contract.");
    }
    expect(USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(
      "credential:user:alice-smith:other"
    )).toBe(false);
    expect(principalRefForCredentialRef(aliceCredentialRef))
      .toBe("principal:user:alice-smith");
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

  it("rejects unsupported constraints on consumed credential fields", () => {
    const driftedSchemas = [
      (() => {
        const schema = structuredClone(userSigningSchema);
        schema.$schema = "unsupported-dialect";
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        Object.assign(schema, { not: { required: ["credential_ref"] } });
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        schema.properties.algorithm.const = "rsa";
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        schema.properties.schema_id.const = "future.schema";
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        schema.required = schema.required.filter(
          (field) => field !== "principal_ref"
        );
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        schema.properties.credential_ref.maxLength = 0;
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        schema.properties.principal_ref.pattern = "[";
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        schema.properties.principal_ref.pattern =
          "^principal:user:[a-z]+(?![\\s\\S])";
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        schema.properties.credential_ref.pattern =
          "^credential:user:[a-z]+:initial(?![\\s\\S])";
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        Object.assign(schema.properties.principal_ref, { minLength: 1 });
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        Object.assign(schema.properties.private_key_pkcs8_pem, {
          maxLength: 8_192
        });
        return schema;
      })(),
      (() => {
        const schema = structuredClone(userSigningSchema);
        Object.assign(schema.properties.public_key_spki_der_b64, {
          maxLength: 128
        });
        return schema;
      })()
    ];

    for (const schema of driftedSchemas) {
      expect(() => readUserSigningImportContract(schema)).toThrow(
        "User signing credential schema snapshot is incompatible with this client."
      );
    }
  });

  it("admits annotations and fields outside the credential projection", () => {
    const schema = structuredClone(userSigningSchema);
    Object.assign(schema.properties.credential_ref, {
      description: "Stable identifier used as the HTTP signature key ID."
    });
    Object.assign(schema.properties, {
      region: { type: "string" }
    });
    schema.required.push("region");
    Object.assign(schema.properties.profile, {
      enum: ["dev-next", "run-next"]
    });

    const contract = readUserSigningImportContract(schema);

    expect(contract.consumedDocumentKeys).not.toContain("profile");
    expect(contract.consumedDocumentKeys).not.toContain("region");
    expect(contract.matchesIdentity({
      credentialRef: "credential:user:alice:initial",
      principalRef: "principal:user:alice"
    })).toBe(true);
  });
});
