import { describe, expect, expectTypeOf, it } from "vitest";
import type { PrincipalRef } from "../../../src/api/principal-ref";

import projectOwnerSigningSchema from "../../../../api-contract/project_owner_private_signing.v1.schema.json";
import {
  PROJECT_OWNER_SIGNING_CONTRACT,
  readProjectOwnerSigningContract
} from "../../../src/auth/project-owner-signing-contract";

describe("project-owner signing credential contract", () => {
  it("projects the reviewed v1 identity bindings", () => {
    expect(PROJECT_OWNER_SIGNING_CONTRACT).toMatchObject({
      algorithm: "ed25519",
      schemaId: "nmr.authority_bootstrap.client_signing.v1"
    });
    expect(PROJECT_OWNER_SIGNING_CONTRACT.bindings).toHaveLength(2);
    expect(PROJECT_OWNER_SIGNING_CONTRACT.bindings).toEqual(expect.arrayContaining([
      {
        profile: "dev",
        credentialId: "credential:nmr-dev-ed25519",
        principalRef: "principal:nmr-dev"
      },
      {
        profile: "run",
        credentialId: "credential:nmr-run-ed25519",
        principalRef: "principal:nmr-run"
      }
    ]));
    expect(Object.isFrozen(PROJECT_OWNER_SIGNING_CONTRACT)).toBe(true);
    expect(Object.isFrozen(PROJECT_OWNER_SIGNING_CONTRACT.bindings)).toBe(true);
    expect(Object.isFrozen(PROJECT_OWNER_SIGNING_CONTRACT.bindings[0])).toBe(true);
    expect(Object.isFrozen(PROJECT_OWNER_SIGNING_CONTRACT.documentKeys)).toBe(true);
    expectTypeOf(PROJECT_OWNER_SIGNING_CONTRACT.bindings[0]?.principalRef)
      .toEqualTypeOf<PrincipalRef | undefined>();
  });

  it("rejects schema drift the client does not implement", () => {
    const driftedSchemas = [
      (() => {
        const schema = structuredClone(projectOwnerSigningSchema);
        schema.$schema = "unsupported-dialect";
        return schema;
      })(),
      (() => {
        const schema = structuredClone(projectOwnerSigningSchema);
        schema.oneOf[0]!.properties.principal_ref.const = "not-a-principal-ref";
        return schema;
      })(),
      (() => {
        const schema = structuredClone(projectOwnerSigningSchema);
        schema.properties.algorithm.const = "rsa";
        return schema;
      })(),
      (() => {
        const schema = structuredClone(projectOwnerSigningSchema);
        schema.properties.private_key_pkcs8_pem.minLength = 2;
        return schema;
      })(),
      (() => {
        const schema = structuredClone(projectOwnerSigningSchema);
        schema.properties.public_key_spki_der_b64.pattern = ".*";
        return schema;
      })()
    ];

    for (const schema of driftedSchemas) {
      expect(() => readProjectOwnerSigningContract(schema)).toThrow(
        "Project-owner signing credential schema snapshot is incompatible with this client."
      );
    }
  });
});
