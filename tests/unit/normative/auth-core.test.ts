import { describe, expect, it } from "vitest";

import { base64UrlDecode } from "../../../src/auth/encoding";
import { signEd25519Bytes } from "../../../src/auth/ed25519-key";
import { createRequestNonce } from "../../../src/auth/nonce";
import { redactHeaderPreview, redactText } from "../../../src/auth/redaction";
import { createSignatureTimestamps } from "../../../src/auth/timestamp";

const SECRET_HEX = Array.from({ length: 32 }, (_, index) =>
  index.toString(16).padStart(2, "0")
).join("");
const EXPECTED_SPKI_FINGERPRINT_BASE64URL =
  "oFCDfYUHBYLM9zlLCYiEfMMSy4glm4lImfbyOc8XkaU";

describe("auth core", () => {
  it("creates unpadded base64url nonces from at least 16 random bytes", () => {
    const nonce = createRequestNonce();

    expect(nonce).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(nonce).not.toContain("=");
    expect(base64UrlDecode(nonce)).toHaveLength(16);
    expect(() => createRequestNonce(15)).toThrow(
      "Request nonce must contain at least 16 random bytes."
    );
    expect(() => createRequestNonce(16.5)).toThrow(
      "Request nonce must contain at least 16 random bytes."
    );
  });

  it("creates browser-clock timestamps with a 60-second default lifetime", () => {
    const timestamps = createSignatureTimestamps(
      Date.UTC(2026, 6, 7, 12, 0, 1, 900)
    );
    expect(timestamps).toEqual(
      {
        created: 1783425601,
        expires: 1783425661
      }
    );
    expect(Object.isFrozen(timestamps)).toBe(true);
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

  it("redacts signed header previews and private key secret text", () => {
    expect(redactText(`secret=${SECRET_HEX}`)).toBe("secret=[redacted]");
    expect(redactText(`secret=0x${SECRET_HEX}`)).toBe("secret=[redacted]");
    expect(redactText("signature sig-abc=:YWJjZGVm=:")).toBe(
      "signature [redacted]"
    );
    expect(
      redactHeaderPreview({
        Signature: "sig-abc=:abcdef:",
        "Signature-Input": `sig-abc=("@method");keyid="credential:test"`,
        Authorization: "Bearer secret",
        "X-Trace": `safe ${SECRET_HEX}`
      })
    ).toEqual({
      Signature: "[redacted]",
      "Signature-Input": "[redacted]",
      Authorization: "[redacted]",
      "X-Trace": "safe [redacted]"
    });
  });

  it("keeps hex-shaped secrets out of diagnostic and log payload previews", () => {
    const diagnosticPayload = {
      credentialId: "credential:test",
      publicKeyFingerprint: EXPECTED_SPKI_FINGERPRINT_BASE64URL,
      secretPreview: redactText(SECRET_HEX),
      headers: redactHeaderPreview({
        Signature: "sig-abc=:abcdef:",
        "Signature-Input": `sig-abc=("@method");keyid="credential:test"`
      })
    };

    expect(JSON.stringify(diagnosticPayload)).not.toContain(SECRET_HEX);
  });

  it("snapshots signing bytes before async crypto handoff", async () => {
    const message = Uint8Array.from([1, 2, 3]);
    let releaseSign!: () => void;
    let signStarted!: () => void;
    const signGate = new Promise<void>((resolve) => {
      releaseSign = resolve;
    });
    const signStartedPromise = new Promise<void>((resolve) => {
      signStarted = resolve;
    });
    let observedMessage: Uint8Array | undefined;
    const signature = signEd25519Bytes(
      {} as CryptoKey,
      message,
      {
        sign: async (_algorithm, _key, data) => {
          signStarted();
          await signGate;
          observedMessage = Uint8Array.from(data as Uint8Array);
          return new ArrayBuffer(64);
        }
      }
    );

    await signStartedPromise;
    message.fill(0);
    releaseSign();
    await signature;

    expect(observedMessage).toEqual(Uint8Array.from([1, 2, 3]));
  });
});
