import { base64UrlDecode, base64UrlEncode } from "./encoding";

const MINIMUM_NONCE_BYTES = 16;

export type RequestNonce = Readonly<{
  bytes: Readonly<Uint8Array>;
  value: string;
}>;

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

export function requireRequestNonceValue(nonce: RequestNonce): string {
  if (!/^[A-Za-z0-9_-]+$/.test(nonce.value) || nonce.value.includes("=")) {
    throw invalidNonce();
  }
  let decoded: Uint8Array;
  try {
    decoded = base64UrlDecode(nonce.value);
  } catch {
    throw invalidNonce();
  }
  if (
    decoded.byteLength < MINIMUM_NONCE_BYTES ||
    base64UrlEncode(decoded) !== nonce.value
  ) {
    throw invalidNonce();
  }
  if (
    nonce.bytes.byteLength !== decoded.byteLength ||
    nonce.bytes.some((byte, index) => byte !== decoded[index])
  ) {
    throw new Error("Request nonce bytes must match the encoded nonce value.");
  }
  return nonce.value;
}

function invalidNonce(): Error {
  return new Error(
    `Request nonce must encode at least ${MINIMUM_NONCE_BYTES} canonical bytes.`
  );
}
