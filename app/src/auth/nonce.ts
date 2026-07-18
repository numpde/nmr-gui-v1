/** Owns the canonical, entropy-checked wire value used as a request nonce. */
import { base64UrlDecode, base64UrlEncode } from "./encoding";

const MINIMUM_NONCE_BYTES = 16;
declare const REQUEST_NONCE_TYPE: unique symbol;

export type RequestNonce = string & { readonly [REQUEST_NONCE_TYPE]: true };

/** Create a nonce with at least 128 bits of browser-generated entropy. */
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

  return requireRequestNonce(base64UrlEncode(bytes));
}

/** Admit one canonical unpadded base64url nonce wire value. */
export function requireRequestNonce(value: unknown): RequestNonce {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9_-]+$/.test(value) ||
    value.includes("=")
  ) {
    throw invalidNonce();
  }
  let decoded: Uint8Array;
  try {
    decoded = base64UrlDecode(value);
  } catch {
    throw invalidNonce();
  }
  if (
    decoded.byteLength < MINIMUM_NONCE_BYTES ||
    base64UrlEncode(decoded) !== value
  ) {
    throw invalidNonce();
  }
  return value as RequestNonce;
}

/** Revalidate a nonce at the signing boundary and return its wire value. */
export function requireRequestNonceValue(nonce: RequestNonce): string {
  return requireRequestNonce(nonce);
}

function invalidNonce(): Error {
  return new Error(
    `Request nonce must encode at least ${MINIMUM_NONCE_BYTES} canonical bytes.`
  );
}
