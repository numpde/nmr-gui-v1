import { describe, expect, it } from "vitest";

import {
  ClientSigningImportError,
  clientSigningDocumentFitsByteLimit,
  importClientSigningJson,
  type ByteBoundedClientSigningDocumentText,
  type ClientSigningSubtleCrypto
} from "../../../src/auth/client-signing-credential";
import { USER_SIGNING_IMPORT_CONTRACT } from "../../../src/auth/user-signing-import-contract";
import {
  decodeBase64Der,
  decodePrivateKeyPem,
  importEd25519KeyPair
} from "../../../src/auth/ed25519-key";

const PRIVATE_KEY_PEM = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f
-----END PRIVATE KEY-----
`;
const PUBLIC_KEY_SPKI_BASE64 =
  "MCowBQYDK2VwAyEAA6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=";
const OTHER_PUBLIC_KEY_SPKI_BASE64 =
  "MCowBQYDK2VwAyEAcSZR9FC6BbY4mLme9fe6RWMujiUn9/cVzWcexAJMxR4=";
const SECRET_CANDIDATE = "SUPER-SECRET-PEM-CANDIDATE";
const INJECTED_EXCEPTION_TEXT = "secret underlying crypto exception";

const BASE_DOCUMENT = {
  schema_id: "nmr.user.private_signing_credential.v2",
  profile: "dev",
  principal_ref: "principal:user:test-user",
  credential_ref: "credential:user:key:v1:36f4a029d90d54fd38dc088257f68413261cbc7d82bec9d4627592edb885a266",
  algorithm: "ed25519",
  private_key_pkcs8_pem: PRIVATE_KEY_PEM,
  public_key_spki_der_b64: PUBLIC_KEY_SPKI_BASE64
};

type SubtleOverrides = Partial<ClientSigningSubtleCrypto>;

function admittedDocument(
  value: string
): ByteBoundedClientSigningDocumentText {
  if (!clientSigningDocumentFitsByteLimit(value)) {
    throw new Error("Fixture exceeds credential document limit.");
  }
  return value;
}

function documentWith(
  overrides: Record<string, unknown> = {}
): ByteBoundedClientSigningDocumentText {
  return admittedDocument(JSON.stringify({ ...BASE_DOCUMENT, ...overrides }));
}

function withoutField(field: string): ByteBoundedClientSigningDocumentText {
  const document = Object.fromEntries(
    Object.entries(BASE_DOCUMENT).filter(([name]) => name !== field)
  );
  return admittedDocument(JSON.stringify(document));
}

function realSubtle(): ClientSigningSubtleCrypto {
  const subtle = globalThis.crypto.subtle;
  return {
    digest: subtle.digest.bind(subtle),
    importKey: subtle.importKey.bind(subtle),
    sign: subtle.sign.bind(subtle),
    verify: subtle.verify.bind(subtle)
  };
}

function subtleWith(overrides: SubtleOverrides = {}): ClientSigningSubtleCrypto {
  const subtle = realSubtle();
  return {
    digest: overrides.digest ?? subtle.digest,
    importKey: overrides.importKey ?? subtle.importKey,
    sign: overrides.sign ?? subtle.sign,
    verify: overrides.verify ?? subtle.verify
  };
}

function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function encodeBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function pemFromDer(bytes: Uint8Array): string {
  const base64 = encodeBase64(bytes);
  const lines = base64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n-----END PRIVATE KEY-----\n`;
}

function withTrailingByte(bytes: Uint8Array): Uint8Array {
  const result = new Uint8Array(bytes.length + 1);
  result.set(bytes);
  result[bytes.length] = 0;
  return result;
}

function withChangedByte(bytes: Uint8Array, index: number): Uint8Array {
  const result = new Uint8Array(bytes);
  const byte = result[index];
  if (byte === undefined) {
    throw new Error("Expected a byte at the requested index.");
  }
  result[index] = byte ^ 1;
  return result;
}

function withNoncanonicalBase64PadBits(value: string): string {
  if (!value.endsWith("=")) {
    throw new Error("Expected a single padded Base64 value.");
  }

  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const finalCharacterIndex = value.length - 2;
  const encodedCharacter = value[finalCharacterIndex];
  if (encodedCharacter === undefined) {
    throw new Error("Expected a final Base64 character.");
  }
  const finalCharacter = alphabet.indexOf(encodedCharacter);
  if (finalCharacter < 0 || finalCharacter % 4 !== 0) {
    throw new Error("Expected canonical Base64 pad bits.");
  }
  const mutatedCharacter = alphabet[finalCharacter + 1];
  if (mutatedCharacter === undefined) {
    throw new Error("Expected a Base64 alphabet successor.");
  }

  return (
    value.slice(0, finalCharacterIndex) +
    mutatedCharacter +
    value.slice(finalCharacterIndex + 1)
  );
}

async function expectImportError(
  input: string,
  kind: ClientSigningImportError["kind"],
  subtle?: ClientSigningSubtleCrypto | null,
  caseLabel?: string
): Promise<string> {
  try {
    const admitted = admittedDocument(input);
    if (subtle === undefined) {
      await importClientSigningJson(admitted);
    } else {
      await importClientSigningJson(admitted, subtle);
    }
  } catch (error) {
    expect(error, caseLabel).toBeInstanceOf(ClientSigningImportError);
    expect(error, caseLabel).toMatchObject({
      name: "ClientSigningImportError",
      kind
    });
    return String(error);
  }

  throw new Error(
    `Expected ${kind} import error${caseLabel ? ` for ${caseLabel}` : ""}.`
  );
}

describe("client signing credential import adversarial behavior", () => {
  it("rejects invalid JSON, non-objects, and arrays", async () => {
    await expectImportError("not-json", "invalid-json");
    await expectImportError("null", "invalid-document");
    await expectImportError("[]", "invalid-document");
  });

  it("requires every API field and validates each field type", async () => {
    const requiredFields = [
      "schema_id",
      "principal_ref",
      "algorithm",
      "credential_ref",
      "private_key_pkcs8_pem",
      "public_key_spki_der_b64"
    ];

    for (const field of requiredFields) {
      await expectImportError(withoutField(field), "invalid-document");
    }

    await expectImportError(
      documentWith({ schema_id: "wrong.schema" }),
      "unsupported-schema"
    );
    await expectImportError(
      documentWith({ algorithm: { name: "Ed25519" } }),
      "invalid-document"
    );
    await expectImportError(
      documentWith({ algorithm: 42 }),
      "invalid-document"
    );
    await expectImportError(
      documentWith({ credential_ref: 42 }),
      "invalid-document"
    );
    await expectImportError(
      documentWith({ principal_ref: "principal:provider:other-user" }),
      "invalid-document",
      null
    );
    await expectImportError(
      documentWith({ credential_ref: "not-a-credential-reference" }),
      "invalid-document",
      null
    );
    await expectImportError(
      documentWith({
        credential_ref:
          "credential:" + "a".repeat(
            USER_SIGNING_IMPORT_CONTRACT.credentialRef.maxLength
          )
      }),
      "invalid-document",
      null
    );
    await expectImportError(
      documentWith({ principal_ref: 42 }),
      "invalid-document"
    );
    await expectImportError(
      documentWith({ private_key_pkcs8_pem: 42 }),
      "invalid-document"
    );
    await expectImportError(
      documentWith({ private_key_pkcs8_pem: "" }),
      "invalid-document"
    );
    await expectImportError(
      documentWith({ public_key_spki_der_b64: 42 }),
      "invalid-document"
    );
    await expectImportError(
      documentWith({ public_key_spki_der_b64: "" }),
      "invalid-document"
    );
  });

  it("reports fields outside the credential projection without rejecting them", async () => {
    const imported = await importClientSigningJson(documentWith({
      profile: "staging-v2",
      future_metadata: { issuer: "authority" }
    }));

    expect(imported.ignoredDocumentKeys).toEqual([
      "profile",
      "future_metadata"
    ]);
  });

  it("rejects unsupported declared algorithms before browser checks", async () => {
    await expectImportError(
      documentWith({ algorithm: "RSA" }),
      "unsupported-algorithm",
      null
    );
  });

  it("reports a missing subtle implementation only after document validation", async () => {
    await expectImportError(documentWith(), "unsupported-browser", null);
    await expectImportError(
      documentWith({ schema_id: "wrong.schema" }),
      "unsupported-schema",
      null
    );
  });

  it("maps a WebCrypto NotSupportedError to unsupported-browser", async () => {
    const subtle = subtleWith({
      importKey: async () => {
        throw new DOMException(INJECTED_EXCEPTION_TEXT, "NotSupportedError");
      }
    });

    await expectImportError(documentWith(), "unsupported-browser", subtle);
  });

  it("maps unsupported signing, verification, and digest operations", async () => {
    const unsupported = async () => {
      throw new DOMException(INJECTED_EXCEPTION_TEXT, "NotSupportedError");
    };

    await expectImportError(
      documentWith(),
      "unsupported-browser",
      subtleWith({ sign: unsupported })
    );
    await expectImportError(
      documentWith(),
      "unsupported-browser",
      subtleWith({ verify: unsupported })
    );
    await expectImportError(
      documentWith(),
      "unsupported-browser",
      subtleWith({ digest: unsupported })
    );
  });

  it("does not trust a lookalike unsupported-browser error", async () => {
    const defect = { name: "NotSupportedError", message: INJECTED_EXCEPTION_TEXT };
    const subtle = subtleWith({
      importKey: async () => {
        throw defect;
      }
    });

    await expect(importClientSigningJson(documentWith(), subtle))
      .rejects.toBe(defect);
  });

  it("rejects malformed, encrypted, multiple, and trailing PEM", async () => {
    const malformedPemCases = [
      { label: "secret text", value: SECRET_CANDIDATE },
      {
        label: "encrypted PEM label",
        value: PRIVATE_KEY_PEM.replace("PRIVATE KEY", "ENCRYPTED PRIVATE KEY")
      },
      {
        label: "multiple PEM documents",
        value: `${PRIVATE_KEY_PEM}${PRIVATE_KEY_PEM}`
      },
      { label: "trailing text", value: `${PRIVATE_KEY_PEM}trailing text` }
    ];

    for (const { label, value } of malformedPemCases) {
      await expectImportError(
        documentWith({ private_key_pkcs8_pem: value }),
        "malformed-pem",
        undefined,
        label
      );
    }
  });

  it("rejects invalid private and public DER after canonical decoding", async () => {
    await expectImportError(
      documentWith({ public_key_spki_der_b64: "AB==" }),
      "invalid-document"
    );

    await expectImportError(
      documentWith({
        public_key_spki_der_b64: withNoncanonicalBase64PadBits(
          PUBLIC_KEY_SPKI_BASE64
        )
      }),
      "invalid-document"
    );

    await expectImportError(
      documentWith({
        private_key_pkcs8_pem: PRIVATE_KEY_PEM.replace(
          "MC4CAQAwBQYDK2VwBCIEIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f",
          "AB=="
        )
      }),
      "malformed-pem"
    );

    const unusablePrivateKeyCases = [
      {
        label: "invalid DER length",
        value: PRIVATE_KEY_PEM.replace(
          "MC4CAQAwBQYDK2VwBCIEIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f",
          "MC0CAQAwBQYDK2VwBCIEIAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f"
        )
      }
    ];

    for (const { label, value } of unusablePrivateKeyCases) {
      await expectImportError(
        documentWith({ private_key_pkcs8_pem: value }),
        "unusable-key",
        undefined,
        label
      );
    }

    await expectImportError(
      documentWith({ public_key_spki_der_b64: `N${PUBLIC_KEY_SPKI_BASE64.slice(1)}` }),
      "unusable-key"
    );
  });

  it("rejects trailing bytes and modified fixed DER structure before import", async () => {
    const privateDer = decodeBase64(PRIVATE_KEY_PEM.split("\n")[1]!);
    const publicDer = decodeBase64(PUBLIC_KEY_SPKI_BASE64);
    const cases = [
      {
        label: "private PKCS#8 trailing byte",
        overrides: {
          private_key_pkcs8_pem: pemFromDer(withTrailingByte(privateDer))
        }
      },
      {
        label: "public SPKI trailing byte",
        overrides: {
          public_key_spki_der_b64: encodeBase64(withTrailingByte(publicDer))
        }
      },
      {
        label: "private PKCS#8 structural byte",
        overrides: {
          private_key_pkcs8_pem: pemFromDer(withChangedByte(privateDer, 9))
        }
      },
      {
        label: "public SPKI structural byte",
        overrides: {
          public_key_spki_der_b64: encodeBase64(withChangedByte(publicDer, 8))
        }
      }
    ];

    for (const { label, overrides } of cases) {
      let importCalls = 0;
      const subtle = subtleWith({
        importKey: async () => {
          importCalls += 1;
          throw new Error("DER validation must precede Web Crypto import.");
        }
      });

      await expectImportError(
        documentWith(overrides),
        "unusable-key",
        subtle,
        label
      );
      expect(importCalls, label).toBe(0);
    }
  });

  it("rejects a mismatched pair of otherwise valid Ed25519 keys", async () => {
    await expectImportError(
      documentWith({ public_key_spki_der_b64: OTHER_PUBLIC_KEY_SPKI_BASE64 }),
      "unusable-key"
    );
  });

  it("rejects imported keys that do not satisfy the private invariant", async () => {
    const fakeKey = {
      type: "private",
      extractable: true,
      algorithm: { name: "Ed25519" },
      usages: ["sign"]
    } as unknown as CryptoKey;
    const subtle = subtleWith({ importKey: async () => fakeKey });

    await expectImportError(documentWith(), "unusable-key", subtle);
  });

  it("rejects imported keys that do not satisfy the public invariant", async () => {
    const privateKey = await globalThis.crypto.subtle.importKey(
      "pkcs8",
      decodePrivateKeyPem(PRIVATE_KEY_PEM),
      { name: "Ed25519" },
      false,
      ["sign"]
    );
    const publicKey = {
      type: "public",
      extractable: true,
      algorithm: { name: "Ed25519" },
      usages: ["verify"]
    } as unknown as CryptoKey;
    let importCount = 0;
    const subtle = subtleWith({
      importKey: async () => {
        importCount += 1;
        return importCount === 1 ? privateKey : publicKey;
      }
    });

    await expectImportError(documentWith(), "unusable-key", subtle);
  });

  it("does not launder an unexpected crypto implementation defect", async () => {
    const defect = new Error(INJECTED_EXCEPTION_TEXT);
    const subtle = subtleWith({
      sign: async () => {
        throw defect;
      }
    });

    await expect(importClientSigningJson(documentWith(), subtle))
      .rejects.toBe(defect);
  });

  it("maps deliberate crypto rejection and pair mismatch to unusable-key", async () => {
    const signFailure = subtleWith({
      sign: async () => {
        throw new DOMException(INJECTED_EXCEPTION_TEXT, "OperationError");
      }
    });
    await expectImportError(documentWith(), "unusable-key", signFailure);

    const verifyFailure = subtleWith({ verify: async () => false });
    await expectImportError(documentWith(), "unusable-key", verifyFailure);
  });

  it("does not echo candidate or underlying exception content", async () => {
    const malformedMessage = await expectImportError(
      documentWith({ private_key_pkcs8_pem: SECRET_CANDIDATE }),
      "malformed-pem"
    );
    expect(malformedMessage).not.toContain(SECRET_CANDIDATE);

    const subtle = subtleWith({
      sign: async () => {
        throw new DOMException(INJECTED_EXCEPTION_TEXT, "OperationError");
      }
    });
    const injectedMessage = await expectImportError(
      documentWith(),
      "unusable-key",
      subtle
    );
    expect(injectedMessage).not.toContain(INJECTED_EXCEPTION_TEXT);
  });

  it("snapshots DER inputs and clears its owned private-key bytes", async () => {
    const privateDer = decodePrivateKeyPem(PRIVATE_KEY_PEM);
    const publicDer = decodeBase64Der(PUBLIC_KEY_SPKI_BASE64);
    const crypto = realSubtle();
    let releaseImport!: () => void;
    let importStarted!: () => void;
    const importGate = new Promise<void>((resolve) => {
      releaseImport = resolve;
    });
    const importStartedPromise = new Promise<void>((resolve) => {
      importStarted = resolve;
    });
    let retainedPrivateBytes: Uint8Array | undefined;
    const subtle = subtleWith({
      importKey: async (format, keyData, algorithm, extractable, keyUsages) => {
        if (format === "jwk") {
          throw new Error("Ed25519 credential import must use DER key data.");
        }
        if (format === "pkcs8") {
          retainedPrivateBytes = keyData as Uint8Array;
          importStarted();
          await importGate;
        }
        return crypto.importKey(
          format,
          keyData as BufferSource,
          algorithm,
          extractable,
          keyUsages
        );
      }
    });

    const imported = importEd25519KeyPair(privateDer, publicDer, subtle);
    await importStartedPromise;
    privateDer.fill(0);
    publicDer.fill(0);
    releaseImport();

    await expect(imported).resolves.toMatchObject({
      publicKeyFingerprint:
        "oFCDfYUHBYLM9zlLCYiEfMMSy4glm4lImfbyOc8XkaU"
    });
    expect(retainedPrivateBytes?.every((byte) => byte === 0)).toBe(true);
  });
});
