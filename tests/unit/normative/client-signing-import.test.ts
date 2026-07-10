import { describe, expect, it } from "vitest";

import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";

const PRIVATE_KEY_PEM = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f
-----END PRIVATE KEY-----
`;
const PUBLIC_KEY_SPKI_BASE64 =
  "MCowBQYDK2VwAyEAA6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=";
const EXPECTED_FINGERPRINT =
  "oFCDfYUHBYLM9zlLCYiEfMMSy4glm4lImfbyOc8XkaU";

function clientSigningDocument(
  overrides: Record<string, unknown> = {}
): string {
  return JSON.stringify({
    schema_id: "nmr.authority_bootstrap.client_signing.v1",
    profile: "dev",
    principal_ref: "principal:nmr-dev",
    credential_ref: "credential:nmr-dev-ed25519",
    algorithm: "ed25519",
    private_key_pkcs8_pem: PRIVATE_KEY_PEM,
    public_key_spki_der_b64: PUBLIC_KEY_SPKI_BASE64,
    ...overrides
  });
}

describe("client signing credential import", () => {
  it("imports the real seed 00..1f fixture with stable metadata", async () => {
    const imported = await importClientSigningJson(clientSigningDocument());

    expect(imported).toMatchObject({
      credentialId: "credential:nmr-dev-ed25519",
      publicKeyFingerprint: EXPECTED_FINGERPRINT
    });
    expect(imported.signingKey).toMatchObject({
      type: "private",
      extractable: false,
      usages: ["sign"],
      algorithm: { name: "Ed25519" }
    });
  });

  it("preserves the API credential reference and supports actual signing", async () => {
    const credentialRef = "credential:nmr-run-ed25519";
    const credential: ImportedSigningCredential = await importClientSigningJson(
      clientSigningDocument({
        profile: "run",
        principal_ref: "principal:nmr-run",
        credential_ref: credentialRef
      })
    );
    const message = new TextEncoder().encode("client signing import test");
    const signature = new Uint8Array(
      await globalThis.crypto.subtle.sign(
        "Ed25519",
        credential.signingKey,
        message
      )
    );
    const publicKey = await globalThis.crypto.subtle.importKey(
      "spki",
      decodeBase64(PUBLIC_KEY_SPKI_BASE64),
      { name: "Ed25519" },
      false,
      ["verify"]
    );

    expect(credential.credentialId).toBe(credentialRef);
    expect(signature).toHaveLength(64);
    await expect(
      globalThis.crypto.subtle.verify(
        "Ed25519",
        publicKey,
        signature,
        message
      )
    ).resolves.toBe(true);
  });

  it("rejects export of the imported private key", async () => {
    const imported = await importClientSigningJson(clientSigningDocument());

    await expect(
      globalThis.crypto.subtle.exportKey("pkcs8", imported.signingKey)
    ).rejects.toThrow();
  });

  it("accepts LF, CRLF, and one optional final newline", async () => {
    const variants = [
      PRIVATE_KEY_PEM,
      PRIVATE_KEY_PEM.replace(/\n/g, "\r\n"),
      PRIVATE_KEY_PEM.replace(/\n$/, ""),
      PRIVATE_KEY_PEM.replace(/\n/g, "\r\n").replace(/\r\n$/, "")
    ];

    for (const privateKeyPkcs8Pem of variants) {
      const imported = await importClientSigningJson(
        clientSigningDocument({ private_key_pkcs8_pem: privateKeyPkcs8Pem })
      );
      expect(imported.publicKeyFingerprint).toBe(EXPECTED_FINGERPRINT);
    }
  });
});

function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}
