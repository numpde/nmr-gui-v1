import { afterEach, describe, expect, it, vi } from "vitest";

import { base64UrlDecode } from "../../../src/auth/encoding";
import {
  isEd25519PublicKeyFingerprint,
  isNonExtractableEd25519SigningKey,
  signEd25519Bytes
} from "../../../src/auth/ed25519-key";
import { createRequestNonce } from "../../../src/auth/nonce";
import { createSignatureTimestamps } from "../../../src/auth/timestamp";

describe("auth core", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("creates unpadded base64url nonces from at least 16 random bytes", () => {
    const nonce = createRequestNonce();

    expect(nonce).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(nonce).not.toContain("=");
    expect(base64UrlDecode(nonce)).toHaveLength(16);
  });

  it("refuses to create a nonce without a cryptographic random source", () => {
    vi.stubGlobal("crypto", undefined);
    expect(() => createRequestNonce()).toThrow(
      "Web Crypto random source is not available in this browser."
    );
  });

  it("propagates cryptographic random-source failure without substituting a nonce", () => {
    const failure = new Error("Browser entropy acquisition failed.");
    vi.spyOn(globalThis.crypto, "getRandomValues").mockImplementation(() => { throw failure; });
    expect(() => createRequestNonce()).toThrow(failure);
  });

  it("admits native signing keys and canonical public-key fingerprints only", async () => {
    const keyPair = await globalThis.crypto.subtle.generateKey(
      "Ed25519",
      false,
      ["sign", "verify"]
    );
    const signingKeyLookalike = {
      algorithm: { name: "Ed25519" },
      extractable: false,
      type: "private",
      usages: ["sign"]
    };

    expect(isNonExtractableEd25519SigningKey(keyPair.privateKey)).toBe(true);
    expect(isNonExtractableEd25519SigningKey(signingKeyLookalike)).toBe(false);
    expect(isEd25519PublicKeyFingerprint("A".repeat(43))).toBe(true);
    for (const malformed of [
      "",
      "A".repeat(42),
      "A".repeat(44),
      `${"A".repeat(42)}=`,
      `${"A".repeat(42)}+`
    ]) {
      expect(isEd25519PublicKeyFingerprint(malformed)).toBe(false);
    }
  });

  it("creates browser-clock timestamps with the decided 60-second lifetime", () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(
      Date.UTC(2026, 6, 7, 12, 0, 1, 900)
    );
    const timestamps = createSignatureTimestamps();
    expect(timestamps).toEqual(
      {
        created: 1783425601,
        expires: 1783425661
      }
    );
    expect(Object.isFrozen(timestamps)).toBe(true);
    now.mockReturnValue(Number.NaN);
    expect(() => createSignatureTimestamps()).toThrow(
      "Signature timestamp clock value must be a non-negative finite number."
    );
    now.mockReturnValue(-1);
    expect(() => createSignatureTimestamps()).toThrow(
      "Signature timestamp clock value must be a non-negative finite number."
    );
    now.mockReturnValue(Number.MAX_SAFE_INTEGER * 1000);
    expect(() => createSignatureTimestamps()).toThrow(
      "Signature timestamp seconds must be safe integers."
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
