import { describe, expect, it } from "vitest";

import { normalizeCredentialMetadata } from "../../../src/auth/credential-metadata";
import { base64UrlEncode, bytesToHex } from "../../../src/auth/encoding";
import {
  deriveEd25519PublicKey,
  detectEd25519Capability,
  importEd25519SigningKey,
  mapEd25519CapabilityToAuthState,
  signEd25519Bytes,
  wrapEd25519PublicKeySpki,
  wrapEd25519SeedPkcs8
} from "../../../src/auth/ed25519-key";
import { createRequestNonce } from "../../../src/auth/nonce";
import { parseRawPrivateSeedHex } from "../../../src/auth/private-seed";
import { redactHeaderPreview, redactText } from "../../../src/auth/redaction";
import { createSignatureTimestamps } from "../../../src/auth/timestamp";

const SEED_HEX = Array.from({ length: 32 }, (_, index) =>
  index.toString(16).padStart(2, "0")
).join("");
const SEED = parseRawPrivateSeedHex(SEED_HEX);
const EXPECTED_PUBLIC_KEY_BASE64URL = "A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg";
const EXPECTED_SPKI_DER_HEX =
  "302a300506032b657003210003a107bff3ce10be1d70dd18e74bc09967e4d6309ba50d5f1ddc8664125531b8";
const EXPECTED_SPKI_FINGERPRINT_BASE64URL =
  "oFCDfYUHBYLM9zlLCYiEfMMSy4glm4lImfbyOc8XkaU";
const EXPECTED_SIGNATURE_HEX =
  "e7a1783d7f86e07c31f651f2cf57a378925525277d50331f2b3da54773e9b7c2bcb709e3ee3dae93ffd7b4375ca7ea5f1cd8919aa7dbfc96b2651905bed69708";

describe("auth core", () => {
  it("normalizes a 32-byte raw private seed encoded as hex", () => {
    const parsed = parseRawPrivateSeedHex(` ${SEED_HEX.toUpperCase()} `);

    expect(parsed.normalizedHex).toBe(SEED_HEX);
    expect(bytesToHex(parsed.bytes)).toBe(SEED_HEX);
  });

  it("accepts displayable key ids while rejecting values the API profile rejects", () => {
    expect(normalizeCredentialMetadata("credential:test-ed25519")).toEqual({
      keyId: "credential:test-ed25519"
    });
    expect(() => normalizeCredentialMetadata(" credential:test ")).toThrow(
      "Credential key id must be non-empty printable text without surrounding whitespace."
    );
    expect(() => normalizeCredentialMetadata("credential:\ntest")).toThrow(
      "Credential key id must be non-empty printable text without surrounding whitespace."
    );
  });

  it("rejects malformed raw private seeds without echoing the candidate", () => {
    const candidate = "ff".repeat(31);

    expect(() => parseRawPrivateSeedHex(candidate)).toThrow(
      "Raw private seed must be 32 bytes encoded as hex."
    );
    try {
      parseRawPrivateSeedHex(candidate);
    } catch (error) {
      expect(String(error)).not.toContain(candidate);
    }
  });

  it("wraps raw Ed25519 seed bytes in deterministic PKCS#8 DER", () => {
    expect(bytesToHex(wrapEd25519SeedPkcs8(SEED.bytes))).toBe(
      `302e020100300506032b657004220420${SEED_HEX}`
    );
  });

  it("wraps raw Ed25519 public keys in deterministic SPKI DER", () => {
    const publicKey = new Uint8Array(32);
    publicKey.fill(7);

    expect(bytesToHex(wrapEd25519PublicKeySpki(publicKey))).toBe(
      `302a300506032b6570032100${"07".repeat(32)}`
    );
  });

  it("signs with native Web Crypto Ed25519 and returns 64-byte signatures", async () => {
    const capability = await detectEd25519Capability();
    expect(capability).toEqual({ status: "supported" });

    const key = await importEd25519SigningKey(SEED);
    const signature = await signEd25519Bytes(
      key,
      new TextEncoder().encode("test message")
    );

    expect(signature).toHaveLength(64);
    expect(bytesToHex(signature)).toBe(EXPECTED_SIGNATURE_HEX);
  });

  it("derives the public key and SPKI fingerprint through native Web Crypto", async () => {
    const publicKey = await deriveEd25519PublicKey(SEED);

    expect(base64UrlEncode(publicKey.rawPublicKeyBytes)).toBe(
      EXPECTED_PUBLIC_KEY_BASE64URL
    );
    expect(bytesToHex(publicKey.spkiDerBytes)).toBe(EXPECTED_SPKI_DER_HEX);
    expect(publicKey.spkiSha256Bytes).toHaveLength(32);
    expect(publicKey.spkiSha256Base64Url).toBe(
      EXPECTED_SPKI_FINGERPRINT_BASE64URL
    );
  });

  it("creates unpadded base64url nonces from at least 16 random bytes", () => {
    const nonce = createRequestNonce();

    expect(nonce.bytes).toHaveLength(16);
    expect(nonce.value).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(nonce.value).not.toContain("=");
    expect(base64UrlEncode(nonce.bytes)).toBe(nonce.value);
    expect(() => createRequestNonce(15)).toThrow(
      "Request nonce must contain at least 16 random bytes."
    );
    expect(() => createRequestNonce(16.5)).toThrow(
      "Request nonce must contain at least 16 random bytes."
    );
  });

  it("creates browser-clock timestamps with a 60-second default lifetime", () => {
    expect(createSignatureTimestamps(Date.UTC(2026, 6, 7, 12, 0, 1, 900))).toEqual(
      {
        created: 1783425601,
        expires: 1783425661
      }
    );
    expect(() => createSignatureTimestamps(Number.NaN)).toThrow(
      "Signature timestamp clock value must be a non-negative finite number."
    );
    expect(() => createSignatureTimestamps(-1)).toThrow(
      "Signature timestamp clock value must be a non-negative finite number."
    );
    expect(() => createSignatureTimestamps(Number.MAX_SAFE_INTEGER * 1000)).toThrow(
      "Signature timestamp seconds must be safe integers."
    );
    expect(() => createSignatureTimestamps(Date.now(), 0)).toThrow(
      "Signature lifetime must be an integer from 1 to 300 seconds."
    );
    expect(() => createSignatureTimestamps(Date.now(), 301)).toThrow(
      "Signature lifetime must be an integer from 1 to 300 seconds."
    );
  });

  it("maps missing or failing Ed25519 Web Crypto support to unsupported-browser", async () => {
    expect(await detectEd25519Capability(null)).toEqual({
      status: "unsupported",
      reason: "missing-web-crypto"
    });
    expect(
      await detectEd25519Capability({
        digest: globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle),
        exportKey: globalThis.crypto.subtle.exportKey.bind(globalThis.crypto.subtle),
        importKey: async () => {
          throw new Error("unsupported");
        },
        sign: globalThis.crypto.subtle.sign.bind(globalThis.crypto.subtle)
      })
    ).toEqual({ status: "unsupported", reason: "ed25519-unavailable" });
    expect(
      mapEd25519CapabilityToAuthState({
        status: "unsupported",
        reason: "ed25519-unavailable"
      })
    ).toBe("unsupported-browser");
  });

  it("redacts signed header previews and raw private seed text", () => {
    expect(redactText(`seed=${SEED_HEX}`)).toBe("seed=[redacted]");
    expect(redactText(`seed=0x${SEED_HEX}`)).toBe("seed=[redacted]");
    expect(redactText("signature sig-abc=:YWJjZGVm=:")).toBe(
      "signature [redacted]"
    );
    expect(
      redactHeaderPreview({
        Signature: "sig-abc=:abcdef:",
        "Signature-Input": `sig-abc=("@method");keyid="credential:test"`,
        Authorization: "Bearer secret",
        "X-Trace": `safe ${SEED_HEX}`
      })
    ).toEqual({
      Signature: "[redacted]",
      "Signature-Input": "[redacted]",
      Authorization: "[redacted]",
      "X-Trace": "safe [redacted]"
    });
  });

  it("keeps private seed out of diagnostic and log payload previews", () => {
    const diagnosticPayload = {
      keyId: "credential:test",
      publicKeyFingerprint: EXPECTED_SPKI_FINGERPRINT_BASE64URL,
      seedPreview: redactText(SEED_HEX),
      headers: redactHeaderPreview({
        Signature: "sig-abc=:abcdef:",
        "Signature-Input": `sig-abc=("@method");keyid="credential:test"`
      })
    };

    expect(JSON.stringify(diagnosticPayload)).not.toContain(SEED_HEX);
  });
});
