import { spawnSync } from "node:child_process";

import { describe, expect, it } from "vitest";

function inspectModel(mutation = "") {
  const program = `
    import { readFileSync } from "node:fs";
    import { buildUserSigningContractModel } from "/repo/app/scripts/user-signing-contract-model.mjs";
    const document = JSON.parse(readFileSync(
      "/repo/api-contract/user_private_signing.v1.schema.json",
      "utf8"
    ));
    ${mutation}
    process.stdout.write(JSON.stringify(buildUserSigningContractModel(document)));
  `;
  return spawnSync(process.execPath, ["--input-type=module", "--eval", program], {
    encoding: "utf8"
  });
}

describe("generated user signing contract", () => {
  it("projects the consumed document fields and their validator", () => {
    const result = inspectModel();

    expect(result.status, result.stderr).toBe(0);
    const model = JSON.parse(result.stdout);
    expect(model.facts).toMatchObject({
      algorithm: "ed25519",
      schemaId: "nmr.user.private_signing_credential.v1",
      credentialRef: { maxLength: 128 },
      principalRef: { maxLength: 128 }
    });
    expect(model.facts.consumedDocumentKeys).not.toContain("profile");
    expect(model.validator.schema).toMatchObject({
      type: "object",
      required: model.facts.consumedDocumentKeys,
      additionalProperties: true
    });
  });

  it.each([
    'document.$schema = "unsupported";',
    'document.not = { required: ["credential_ref"] };',
    'document.properties.algorithm.const = "rsa";',
    'document.properties.schema_id.const = "future.schema";',
    'document.required = document.required.filter((field) => field !== "principal_ref");',
    'document.properties.credential_ref.maxLength = 0;',
    'document.properties.principal_ref.pattern = "[";',
    'document.properties.principal_ref.pattern = "^principal:user:[a-z]+(?![\\\\s\\\\S])";',
    'document.properties.credential_ref.pattern = "^credential:user:[a-z]+:initial(?![\\\\s\\\\S])";',
    'document.properties.private_key_pkcs8_pem.maxLength = 8192;',
    'document.properties.public_key_spki_der_b64.maxLength = 128;'
  ])("rejects incompatible behavior before generating browser code", (mutation) => {
    const result = inspectModel(mutation);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      "User signing credential schema snapshot is incompatible with this client."
    );
  });

  it("admits annotations and unconsumed schema fields", () => {
    const result = inspectModel(`
      document.properties.credential_ref.description = "Credential identity";
      document.properties.region = { type: "string" };
      document.required.push("region");
      document.properties.profile.enum = ["future"];
    `);

    expect(result.status, result.stderr).toBe(0);
    const model = JSON.parse(result.stdout);
    expect(model.facts.consumedDocumentKeys).not.toContain("region");
    expect(model.validator.schema.properties).not.toHaveProperty("region");
  });
});
