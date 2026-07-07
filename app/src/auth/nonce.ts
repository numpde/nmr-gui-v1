import { base64UrlEncode } from "./encoding";

const MINIMUM_NONCE_BYTES = 16;

export type RequestNonce = {
  bytes: Uint8Array;
  value: string;
};

export function createRequestNonce(byteLength = MINIMUM_NONCE_BYTES): RequestNonce {
  if (!Number.isInteger(byteLength) || byteLength < MINIMUM_NONCE_BYTES) {
    throw new Error("Request nonce must contain at least 16 random bytes.");
  }

  const bytes = new Uint8Array(byteLength);
  const crypto = globalThis.crypto;
  if (crypto === undefined) {
    throw new Error("Web Crypto random source is not available in this browser.");
  }
  crypto.getRandomValues(bytes);

  return {
    bytes,
    value: base64UrlEncode(bytes)
  };
}
