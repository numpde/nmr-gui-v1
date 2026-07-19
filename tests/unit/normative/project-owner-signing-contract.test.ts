import { describe, expect, it } from "vitest";

import projectOwnerSigningSchema from "../../../../api-contract/project_owner_private_signing.v1.schema.json";
import {
  PROJECT_OWNER_SIGNING_CONTRACT,
  readProjectOwnerSigningContract
} from "../../../src/auth/project-owner-signing-contract";

describe("project-owner signing credential contract", () => {
  it("projects only the credential fields consumed by the client", () => {
    expect(PROJECT_OWNER_SIGNING_CONTRACT).toMatchObject({
      algorithm: "ed25519",
      schemaId: "nmr.authority_bootstrap.client_signing.v1"
    });
    expect(PROJECT_OWNER_SIGNING_CONTRACT.documentKeys).not.toContain("profile");
    expect(Object.isFrozen(PROJECT_OWNER_SIGNING_CONTRACT)).toBe(true);
    expect(Object.isFrozen(PROJECT_OWNER_SIGNING_CONTRACT.documentKeys)).toBe(true);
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
