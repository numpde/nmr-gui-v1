import { describe, expect, it } from "vitest";

import {
  importClientSigningJson,
  type ImportedSigningCredential
} from "../../../src/auth/client-signing-credential";
import {
  CLIENT_SIGNING_PRIVATE_KEY_PEM,
  CLIENT_SIGNING_PUBLIC_KEY_SPKI_BASE64,
  clientSigningJson
} from "../helpers/client-signing-credential";
const EXPECTED_FINGERPRINT =
  "oFCDfYUHBYLM9zlLCYiEfMMSy4glm4lImfbyOc8XkaU";

describe("client signing credential import", () => {
  it("imports the real seed 00..1f fixture with stable metadata", async () => {
    const imported = await importClientSigningJson(clientSigningJson());

    expect(imported).toMatchObject({
      credentialId: "credential:nmr-dev-ed25519",
      principalRef: "principal:nmr-dev",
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
      clientSigningJson({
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
      decodeBase64(CLIENT_SIGNING_PUBLIC_KEY_SPKI_BASE64),
      { name: "Ed25519" },
      false,
      ["verify"]
    );

    expect(credential.credentialId).toBe(credentialRef);
    expect(credential.principalRef).toBe("principal:nmr-run");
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
    const imported = await importClientSigningJson(clientSigningJson());

    await expect(
      globalThis.crypto.subtle.exportKey("pkcs8", imported.signingKey)
    ).rejects.toThrow();
  });

  it("rejects duplicate credential document members", async () => {
    const ambiguous = clientSigningJson().replace(
      '"algorithm":"ed25519"',
      '"algorithm":"rsa","algorithm":"ed25519"'
    );

    await expect(importClientSigningJson(ambiguous)).rejects.toMatchObject({
      name: "ClientSigningImportError",
      kind: "invalid-document"
    });
  });

  it("accepts LF, CRLF, and one optional final newline", async () => {
    const variants = [
      CLIENT_SIGNING_PRIVATE_KEY_PEM,
      CLIENT_SIGNING_PRIVATE_KEY_PEM.replace(/\n/g, "\r\n"),
      CLIENT_SIGNING_PRIVATE_KEY_PEM.replace(/\n$/, ""),
      CLIENT_SIGNING_PRIVATE_KEY_PEM.replace(/\n/g, "\r\n").replace(/\r\n$/, "")
    ];

    for (const privateKeyPkcs8Pem of variants) {
      const imported = await importClientSigningJson(
        clientSigningJson({ private_key_pkcs8_pem: privateKeyPkcs8Pem })
      );
      expect(imported.publicKeyFingerprint).toBe(EXPECTED_FINGERPRINT);
    }
  });
});

function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}
