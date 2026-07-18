import { describe, expect, it } from "vitest";

import { base64UrlDecode } from "../../../src/auth/encoding";
import { signEd25519Bytes } from "../../../src/auth/ed25519-key";
import { createRequestNonce } from "../../../src/auth/nonce";
import { createSignatureTimestamps } from "../../../src/auth/timestamp";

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
