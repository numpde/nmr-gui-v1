import { requireBoundedPublicStringSchemaContract } from "./public-contract-source";

declare const SHA256_FINGERPRINT_TYPE: unique symbol;

const SHA256_FINGERPRINT_PREFIX = "sha256:";
const SHA256_FINGERPRINT_CONTRACT =
  requireBoundedPublicStringSchemaContract("Fingerprint");
if (
  SHA256_FINGERPRINT_CONTRACT.minLength !==
  SHA256_FINGERPRINT_CONTRACT.maxLength
) {
  throw new Error("API contract Fingerprint must have one canonical length.");
}
export type Sha256Fingerprint = string & {
  readonly [SHA256_FINGERPRINT_TYPE]: true;
};

/** Identifies an expected browser WebCrypto capability failure. */
export class Sha256FingerprintUnavailableError extends Error {
  constructor(cause: DOMException) {
    super("SHA-256 fingerprinting is unavailable.", { cause });
    this.name = "Sha256FingerprintUnavailableError";
  }
}

export function isSha256Fingerprint(
  value: unknown
): value is Sha256Fingerprint {
  return SHA256_FINGERPRINT_CONTRACT.matches(value);
}

export function requireSha256Fingerprint(
  name: string,
  value: unknown
): Sha256Fingerprint {
  if (!isSha256Fingerprint(value)) {
    throw new Error(`${name} must match the API Fingerprint contract.`);
  }
  return value;
}

export async function sha256Fingerprint(
  value: string | Uint8Array
): Promise<Sha256Fingerprint> {
  const source =
    typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digestInput = new Uint8Array(source.byteLength);
  digestInput.set(source);
  let digest: ArrayBuffer;
  try {
    digest = await globalThis.crypto.subtle.digest("SHA-256", digestInput.buffer);
  } catch (error) {
    if (error instanceof DOMException) {
      throw new Sha256FingerprintUnavailableError(error);
    }
    throw error;
  }
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return requireSha256Fingerprint(
    "Computed SHA-256 fingerprint",
    `${SHA256_FINGERPRINT_PREFIX}${hex}`
  );
}
