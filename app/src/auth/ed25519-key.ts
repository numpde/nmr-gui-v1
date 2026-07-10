import { base64Encode, base64UrlEncode } from "./encoding";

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
const ED25519_ALGORITHM = { name: "Ed25519" } as const;
const IMPORT_PROOF_CHALLENGE = new TextEncoder().encode(
  "nmr-gui-client-signing-import-v1"
);

export type Ed25519CredentialSubtleCrypto = Pick<
  SubtleCrypto,
  "digest" | "importKey" | "sign" | "verify"
>;

export type ImportedEd25519KeyPair = {
  signingKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeyFingerprint: string;
};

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
  assertCanonicalFixedDer(
    privateKeyPkcs8Der,
    ED25519_PKCS8_PREFIX,
    ED25519_PKCS8_LENGTH
  );
  assertCanonicalFixedDer(
    publicKeySpkiDer,
    ED25519_SPKI_PREFIX,
    ED25519_SPKI_LENGTH
  );

  const signingKey = await subtle.importKey(
    "pkcs8",
    privateKeyPkcs8Der,
    ED25519_ALGORITHM,
    false,
    ["sign"]
  );
  assertSigningKeyInvariant(signingKey);

  const publicKey = await subtle.importKey(
    "spki",
    publicKeySpkiDer,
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
    throw new Error("Ed25519 signing and verification keys do not match.");
  }

  return {
    signingKey,
    publicKey,
    publicKeyFingerprint: await spkiSha256Fingerprint(publicKeySpkiDer, subtle)
  };
}

export async function spkiSha256Fingerprint(
  spkiDer: Uint8Array,
  subtle: Pick<SubtleCrypto, "digest">
): Promise<string> {
  return base64UrlEncode(await sha256(spkiDer, subtle));
}

export function isNotSupportedErrorLike(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  try {
    return (
      "name" in error &&
      typeof error.name === "string" &&
      error.name === "NotSupportedError"
    );
  } catch {
    return false;
  }
}

export async function signEd25519Bytes(
  key: CryptoKey,
  message: Uint8Array,
  subtle: Pick<SubtleCrypto, "sign"> = requireSubtleCrypto()
): Promise<Uint8Array> {
  const signature = await subtle.sign(ED25519_ALGORITHM, key, message);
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
  if (
    value.length === 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  ) {
    throw new Error("Malformed base64.");
  }

  try {
    const bytes = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
    if (base64Encode(bytes) !== value) {
      throw new Error("Noncanonical base64.");
    }
    return bytes;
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
    throw new Error("Ed25519 key DER has a noncanonical length.");
  }

  for (let index = 0; index < prefix.length; index += 1) {
    if (derBytes[index] !== prefix[index]) {
      throw new Error("Ed25519 key DER has a noncanonical structure.");
    }
  }
}

function assertSigningKeyInvariant(key: CryptoKey): void {
  if (
    key.type !== "private" ||
    key.extractable ||
    key.algorithm.name !== "Ed25519" ||
    key.usages.length !== 1 ||
    key.usages[0] !== "sign"
  ) {
    throw new Error("Imported Ed25519 signing key has invalid properties.");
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
    throw new Error("Imported Ed25519 verification key has invalid properties.");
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
