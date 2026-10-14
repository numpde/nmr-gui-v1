import {
  clientSigningDocumentFitsByteLimit,
  type ByteBoundedClientSigningDocumentText
} from "../../../src/auth/client-signing-credential";
import {
  type CredentialRef,
  USER_SIGNING_IMPORT_CONTRACT
} from "../../../src/auth/user-signing-import-contract";

export const CLIENT_SIGNING_PRIVATE_KEY_PEM = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f
-----END PRIVATE KEY-----
`;
export const CLIENT_SIGNING_PUBLIC_KEY_SPKI_BASE64 =
  "MCowBQYDK2VwAyEAA6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=";
export const CLIENT_SIGNING_CREDENTIAL_ID = credentialRef(
  "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266"
);
export const CLIENT_SIGNING_PRINCIPAL_REF = "principal:user:test-user";

export function credentialRef(value: unknown): CredentialRef {
  if (!USER_SIGNING_IMPORT_CONTRACT.credentialRef.matches(value)) {
    throw new Error("Invalid test CredentialRef fixture.");
  }
  return value;
}

export function clientSigningJson(
  overrides: Record<string, unknown> = {}
): ByteBoundedClientSigningDocumentText {
  const value = JSON.stringify({
    schema_id: "nmr.user.private_signing_credential.v2",
    profile: "dev",
    principal_ref: CLIENT_SIGNING_PRINCIPAL_REF,
    credential_ref: CLIENT_SIGNING_CREDENTIAL_ID,
    algorithm: "ed25519",
    private_key_pkcs8_pem: CLIENT_SIGNING_PRIVATE_KEY_PEM,
    public_key_spki_der_b64: CLIENT_SIGNING_PUBLIC_KEY_SPKI_BASE64,
    ...overrides
  });
  if (!clientSigningDocumentFitsByteLimit(value)) {
    throw new Error("Credential JSON fixture exceeds document limit.");
  }
  return value;
}

export const CLIENT_SIGNING_JSON = clientSigningJson();
