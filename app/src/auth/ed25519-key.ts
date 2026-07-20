import {
  canonicalBase64Bytes,
  parseCanonicalBase64
} from "../protocol/canonical-base64";
import { isRecord } from "../protocol/object-shape";
import { base64UrlDecode, base64UrlEncode } from "./encoding";

const ED25519_PKCS8_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04,
  0x22, 0x04, 0x20
]);

const ED25519_SPKI_PREFIX = Uint8Array.from([
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00
]);

const ED25519_KEY_BYTES = 32;
const ED25519_PKCS8_LENGTH = ED25519_PKCS8_PREFIX.length + ED25519_KEY_BYTES;
const ED25519_SPKI_LENGTH = ED25519_SPKI_PREFIX.length + ED25519_KEY_BYTES;
const SHA256_DIGEST_BYTES = 32;
const SHA256_BASE64URL_LENGTH = 43;
const ED25519_ALGORITHM = { name: "Ed25519" } as const;
const IMPORT_PROOF_CHALLENGE = new TextEncoder().encode(
  "nmr-gui-client-signing-import-v1"
);
const CREDENTIAL_REJECTION_ERROR_NAMES = new Set([
  "DataError",
  "InvalidAccessError",
  "OperationError",
  "SyntaxError"
]);

export type Ed25519CredentialSubtleCrypto = Pick<
  SubtleCrypto,
  "digest" | "importKey" | "sign" | "verify"
>;

type ImportedEd25519KeyPair = Readonly<{
  signingKey: CryptoKey;
  publicKeyFingerprint: Ed25519PublicKeyFingerprint;
}>;

declare const ED25519_PUBLIC_KEY_FINGERPRINT_TYPE: unique symbol;

export type Ed25519PublicKeyFingerprint = string & {
  readonly [ED25519_PUBLIC_KEY_FINGERPRINT_TYPE]: true;
};

class InvalidEd25519CredentialError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidEd25519CredentialError";
  }
}

export function decodePrivateKeyPem(pem: string): Uint8Array {
  const normalizedPem = normalizePemLineEndings(pem);
  const lines = normalizedPem.split("\n");

  if (lines.at(-1) === "") {
    lines.pop();
  }

  if (
    lines.length < 3 ||
    lines[0] !== "-----BEGIN PRIVATE KEY-----" ||
    lines.at(-1) !== "-----END PRIVATE KEY-----"
  ) {
    throw new Error("Malformed private key PEM.");
  }

  const bodyLines = lines.slice(1, -1);
  if (
    bodyLines.some((line) => line.length === 0) ||
    bodyLines.some((line) => line.length > 64) ||
    bodyLines.slice(0, -1).some((line) => line.length !== 64)
  ) {
    throw new Error("Malformed private key PEM.");
  }

  try {
    return decodeCanonicalBase64(bodyLines.join(""));
  } catch {
    throw new Error("Malformed private key PEM.");
  }
}

export function decodeBase64Der(value: string): Uint8Array {
  return decodeCanonicalBase64(value);
}

export async function importEd25519KeyPair(
  privateKeyPkcs8Der: Uint8Array,
  publicKeySpkiDer: Uint8Array,
  subtle: Ed25519CredentialSubtleCrypto
): Promise<ImportedEd25519KeyPair> {
  const privateKeyBytes = new Uint8Array(privateKeyPkcs8Der);
  const publicKeyBytes = new Uint8Array(publicKeySpkiDer);
  try {
    assertCanonicalFixedDer(
      privateKeyBytes,
      ED25519_PKCS8_PREFIX,
      ED25519_PKCS8_LENGTH
    );
    assertCanonicalFixedDer(
      publicKeyBytes,
      ED25519_SPKI_PREFIX,
      ED25519_SPKI_LENGTH
    );
    const signingKey = await subtle.importKey(
      "pkcs8",
      privateKeyBytes,
      ED25519_ALGORITHM,
      false,
      ["sign"]
    );
    assertSigningKeyInvariant(signingKey);

    const publicKey = await subtle.importKey(
      "spki",
      publicKeyBytes,
      ED25519_ALGORITHM,
      false,
      ["verify"]
    );
    assertVerificationKeyInvariant(publicKey);

    const signature = await subtle.sign(
      ED25519_ALGORITHM,
      signingKey,
      IMPORT_PROOF_CHALLENGE
    );
    const pairMatches = await subtle.verify(
      ED25519_ALGORITHM,
      publicKey,
      signature,
      IMPORT_PROOF_CHALLENGE
    );
    if (!pairMatches) {
      throw new InvalidEd25519CredentialError(
        "Ed25519 signing and verification keys do not match."
      );
    }

    return Object.freeze({
      signingKey,
      publicKeyFingerprint: await spkiSha256Fingerprint(publicKeyBytes, subtle)
    });
  } finally {
    // This copy contains the private seed and is no longer needed after import.
    privateKeyBytes.fill(0);
  }
}

export function isNonExtractableEd25519SigningKey(
  value: unknown
): value is CryptoKey {
  return (
    typeof globalThis.CryptoKey === "function" &&
    value instanceof globalThis.CryptoKey &&
    isRecord(value) &&
    value.type === "private" &&
    value.extractable === false &&
    isRecord(value.algorithm) &&
    value.algorithm.name === ED25519_ALGORITHM.name &&
    Array.isArray(value.usages) &&
    value.usages.length === 1 &&
    value.usages[0] === "sign"
  );
}

export function isEd25519PublicKeyFingerprint(
  value: unknown
): value is Ed25519PublicKeyFingerprint {
  if (
    typeof value !== "string" ||
    value.length !== SHA256_BASE64URL_LENGTH
  ) return false;
  try {
    const digest = base64UrlDecode(value);
    return digest.byteLength === SHA256_DIGEST_BYTES &&
      base64UrlEncode(digest) === value;
  } catch {
    return false;
  }
}

function requireEd25519PublicKeyFingerprint(
  name: string,
  value: unknown
): Ed25519PublicKeyFingerprint {
  if (!isEd25519PublicKeyFingerprint(value)) {
    throw new Error(
      `${name} must be a canonical base64url-encoded SHA-256 digest.`
    );
  }
  return value;
}

async function spkiSha256Fingerprint(
  spkiDer: Uint8Array,
  subtle: Pick<SubtleCrypto, "digest">
): Promise<Ed25519PublicKeyFingerprint> {
  return requireEd25519PublicKeyFingerprint(
    "Computed Ed25519 public-key fingerprint",
    base64UrlEncode(await sha256(spkiDer, subtle))
  );
}

export function isCredentialRejectionError(error: unknown): boolean {
  if (error instanceof InvalidEd25519CredentialError) {
    return true;
  }
  return error instanceof DOMException &&
    CREDENTIAL_REJECTION_ERROR_NAMES.has(error.name);
}

export async function signEd25519Bytes(
  key: CryptoKey,
  message: Uint8Array,
  subtle: Pick<SubtleCrypto, "sign"> = requireSubtleCrypto()
): Promise<Uint8Array> {
  const signature = await subtle.sign(
    ED25519_ALGORITHM,
    key,
    new Uint8Array(message)
  );
  return new Uint8Array(signature);
}

function normalizePemLineEndings(value: string): string {
  const normalized = value.replaceAll("\r\n", "\n");
  if (normalized.includes("\r")) {
    throw new Error("Malformed private key PEM.");
  }
  return normalized;
}

function decodeCanonicalBase64(value: string): Uint8Array {
  const canonical = parseCanonicalBase64(value);
  if (canonical === undefined) {
    throw new Error("Malformed base64.");
  }

  try {
    return canonicalBase64Bytes(canonical);
  } catch {
    throw new Error("Malformed base64.");
  }
}

function assertCanonicalFixedDer(
  derBytes: Uint8Array,
  prefix: Uint8Array,
  expectedLength: number
): void {
  if (derBytes.byteLength !== expectedLength) {
    throw new InvalidEd25519CredentialError(
      "Ed25519 key DER has a noncanonical length."
    );
  }

  for (let index = 0; index < prefix.length; index += 1) {
    if (derBytes[index] !== prefix[index]) {
      throw new InvalidEd25519CredentialError(
        "Ed25519 key DER has a noncanonical structure."
      );
    }
  }
}

function assertSigningKeyInvariant(key: CryptoKey): void {
  if (!isNonExtractableEd25519SigningKey(key)) {
    throw new InvalidEd25519CredentialError(
      "Imported Ed25519 signing key has invalid properties."
    );
  }
}

function assertVerificationKeyInvariant(key: CryptoKey): void {
  if (
    key.type !== "public" ||
    key.extractable ||
    key.algorithm.name !== "Ed25519" ||
    key.usages.length !== 1 ||
    key.usages[0] !== "verify"
  ) {
    throw new InvalidEd25519CredentialError(
      "Imported Ed25519 verification key has invalid properties."
    );
  }
}

async function sha256(
  bytes: Uint8Array,
  subtle: Pick<SubtleCrypto, "digest">
): Promise<Uint8Array> {
  return new Uint8Array(await subtle.digest("SHA-256", bytes));
}

function requireSubtleCrypto(): Pick<SubtleCrypto, "sign"> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle === undefined) {
    throw new Error("Web Crypto is not available in this browser.");
  }
  return subtle;
}
