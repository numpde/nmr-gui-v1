import { describe, expect, it, vi } from "vitest";

import {
  CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES,
  clientSigningDocumentFitsByteLimit,
  clientSigningDocumentHasExpectedShape,
  importClientSigningJson,
  type ByteBoundedClientSigningDocumentText,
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
  it("recognizes supported credential shapes without treating structure as usable keys", async () => {
    expect(clientSigningDocumentHasExpectedShape(clientSigningJson())).toBe(true);
    expect(clientSigningDocumentHasExpectedShape(clientSigningJson({
      schema_id: "nmr.user.private_signing_credential.v1",
      credential_ref: "credential:user:test-user:initial"
    }))).toBe(true);
    const badKey = clientSigningJson({ private_key_pkcs8_pem: "not a PEM key" });
    expect(clientSigningDocumentHasExpectedShape(badKey)).toBe(true);
    await expect(importClientSigningJson(badKey)).rejects.toMatchObject({ kind: "malformed-pem" });
  });

  it.each([
    "", " ", "{", "{}", "[]", "null",
    clientSigningJson({ schema_id: "unknown" }),
    clientSigningJson({ algorithm: "rsa" }),
    clientSigningJson({ private_key_pkcs8_pem: undefined }),
    clientSigningJson({ principal_ref: "not a principal" }),
    clientSigningJson({ public_key_spki_der_b64: "!" }),
    clientSigningJson().replace('"algorithm":"ed25519"', '"algorithm":"ed25519","algorithm":"ed25519"'),
    `${clientSigningJson()}${" ".repeat(CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES)}`
  ])("does not recognize malformed, incomplete or unsupported input (%#)", (text) => {
    expect(clientSigningDocumentHasExpectedShape(text)).toBe(false);
  });

  it("accepts v1 without renaming its credential and rejects mismatched accounts", async () => {
    await expect(importClientSigningJson(clientSigningJson({
      schema_id: "nmr.user.private_signing_credential.v1",
      credential_ref: "credential:user:test-user:initial"
    }))).resolves.toMatchObject({ credentialId: "credential:user:test-user:initial", principalRef: "principal:user:test-user" });
    await expect(importClientSigningJson(clientSigningJson({
      schema_id: "nmr.user.private_signing_credential.v1",
      credential_ref: "credential:user:test-user:initial",
      principal_ref: "principal:user:other-user"
    }))).rejects.toMatchObject({ kind: "invalid-document" });
    await expect(importClientSigningJson(clientSigningJson({
      credential_ref: "credential:user:test-user:initial"
    }))).rejects.toMatchObject({ kind: "invalid-document" });
  });

  it("accepts the account reference independently of the opaque v2 key reference", async () => {
    await expect(importClientSigningJson(clientSigningJson({
      principal_ref: "principal:user:another-account"
    }))).resolves.toMatchObject({ principalRef: "principal:user:another-account" });
  });

  function admitted(value: string): ByteBoundedClientSigningDocumentText {
    if (!clientSigningDocumentFitsByteLimit(value)) {
      throw new Error("Fixture exceeds credential document limit.");
    }
    return value;
  }

  it("does not blame credential JSON for a parser implementation defect", async () => {
    const parser = vi.spyOn(JSON, "parse").mockImplementationOnce(() => {
      throw new Error("parser defect");
    });
    try {
      await expect(importClientSigningJson(clientSigningJson()))
        .rejects.toThrow("parser defect");
    } finally {
      parser.mockRestore();
    }
  });

  it("accepts an admitted document at the exact byte limit", async () => {
    const fixture = clientSigningJson();
    const atLimit = fixture + " ".repeat(
      CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES -
        new TextEncoder().encode(fixture).byteLength
    );

    expect(clientSigningDocumentFitsByteLimit(atLimit)).toBe(true);
    await expect(importClientSigningJson(admitted(atLimit))).resolves.toMatchObject({
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266"
    });
  });

  it("counts UTF-8 bytes rather than JavaScript string units", () => {
    const value = "é".repeat(CLIENT_SIGNING_DOCUMENT_MAX_UTF8_BYTES / 2);

    expect(clientSigningDocumentFitsByteLimit(value)).toBe(true);
    expect(clientSigningDocumentFitsByteLimit(`${value}é`)).toBe(false);
  });

  it("imports the real seed 00..1f fixture with stable metadata", async () => {
    const imported = await importClientSigningJson(clientSigningJson());

    expect(imported).toMatchObject({
      credentialId: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
      ignoredDocumentKeys: ["profile"],
      principalRef: "principal:user:test-user",
      publicKeyFingerprint: EXPECTED_FINGERPRINT
    });
    expect(imported.signingKey).toMatchObject({
      type: "private",
      extractable: false,
      usages: ["sign"],
      algorithm: { name: "Ed25519" }
    });
    expect(Object.isFrozen(imported)).toBe(true);
  });

  it("preserves the API credential reference and supports actual signing", async () => {
    const credentialRef = "credential:user:key:v1:2b1e446cfd4076790aac2fa2686d16d2954f6de011ee03f5e65fb3ea6c7b0811";
    const credential: ImportedSigningCredential = await importClientSigningJson(
      clientSigningJson({
        profile: "run",
        principal_ref: "principal:user:run-user",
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
    expect(credential.principalRef).toBe("principal:user:run-user");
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

  it("imports consumed fields without owning deployment metadata", async () => {
    const imported = await importClientSigningJson(clientSigningJson({
      profile: "dev-local",
      principal_ref: "principal:user:local-user",
      credential_ref: "credential:user:key:v1:2fb1ef48bf0a98be0d3cd662936fd3abc33d0f38cbbb7a4667cf1bfe9d6646c4",
      issued_for: "local edge"
    }));

    expect(imported).toMatchObject({
      credentialId: "credential:user:key:v1:2fb1ef48bf0a98be0d3cd662936fd3abc33d0f38cbbb7a4667cf1bfe9d6646c4",
      ignoredDocumentKeys: ["profile", "issued_for"],
      principalRef: "principal:user:local-user"
    });
  });

  it("rejects export of the imported private key", async () => {
    const imported = await importClientSigningJson(clientSigningJson());

    await expect(
      globalThis.crypto.subtle.exportKey("pkcs8", imported.signingKey)
    ).rejects.toThrow();
  });

  it("rejects duplicate credential document members", async () => {
    const ambiguous = admitted(clientSigningJson().replace(
      '"algorithm":"ed25519"',
      '"algorithm":"rsa","algorithm":"ed25519"'
    ));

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
