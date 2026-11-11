/** Owns the canonical, entropy-checked wire value used as a request nonce. */
import { secureRandomBytes } from "../browser/secure-random";
import { base64UrlDecode, base64UrlEncode } from "./encoding";
import { rootContract } from "../generated/nmr-api/root-contract";

const MINIMUM_NONCE_BYTES = rootContract.signatureProfile.minimum_nonce_bytes;
declare const REQUEST_NONCE_TYPE: unique symbol;

export type RequestNonce = string & { readonly [REQUEST_NONCE_TYPE]: true };

/** Create a nonce with at least 128 bits of browser-generated entropy. */
export function createRequestNonce(): RequestNonce {
  const bytes = secureRandomBytes(MINIMUM_NONCE_BYTES);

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

function invalidNonce(): Error {
  return new Error(
    `Request nonce must encode at least ${MINIMUM_NONCE_BYTES} canonical bytes.`
  );
}
