import { base64Encode, base64UrlDecode, base64UrlEncode } from "./encoding";
import type { RawPrivateSeed } from "./private-seed";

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

export type Ed25519SubtleCrypto = Pick<
  SubtleCrypto,
  "digest" | "exportKey" | "importKey" | "sign"
>;

export type Ed25519CredentialSubtleCrypto = Pick<
  SubtleCrypto,
  "digest" | "importKey" | "sign" | "verify"
>;

export type DerivedEd25519PublicKey = {
  rawPublicKeyBytes: Uint8Array;
  spkiDerBytes: Uint8Array;
  spkiSha256Bytes: Uint8Array;
  spkiSha256Base64Url: string;
};

export type ImportedEd25519KeyPair = {
  signingKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeyFingerprint: string;
};

export type Ed25519Capability =
  | { status: "supported" }
  | { status: "unsupported"; reason: "missing-web-crypto" | "ed25519-unavailable" };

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

export function wrapEd25519SeedPkcs8(seedBytes: Uint8Array): Uint8Array {
  if (seedBytes.byteLength !== 32) {
    throw new Error("Ed25519 private seed must contain exactly 32 bytes.");
  }

  const wrapped = new Uint8Array(ED25519_PKCS8_PREFIX.length + seedBytes.length);
  wrapped.set(ED25519_PKCS8_PREFIX);
  wrapped.set(seedBytes, ED25519_PKCS8_PREFIX.length);
  return wrapped;
}

export function wrapEd25519PublicKeySpki(rawPublicKeyBytes: Uint8Array): Uint8Array {
  if (rawPublicKeyBytes.byteLength !== 32) {
    throw new Error("Ed25519 public key must contain exactly 32 bytes.");
  }

  const wrapped = new Uint8Array(
    ED25519_SPKI_PREFIX.length + rawPublicKeyBytes.length
  );
  wrapped.set(ED25519_SPKI_PREFIX);
  wrapped.set(rawPublicKeyBytes, ED25519_SPKI_PREFIX.length);
  return wrapped;
}

export async function importEd25519SigningKey(
  seed: RawPrivateSeed,
  subtle: Ed25519SubtleCrypto = requireSubtleCrypto()
): Promise<CryptoKey> {
  return subtle.importKey(
    "pkcs8",
    wrapEd25519SeedPkcs8(seed.bytes),
    ED25519_ALGORITHM,
    false,
    ["sign"]
  );
}

export async function deriveEd25519PublicKey(
  seed: RawPrivateSeed,
  subtle: Ed25519SubtleCrypto = requireSubtleCrypto()
): Promise<DerivedEd25519PublicKey> {
  // The legacy seed API derives the public member through an extractable
  // temporary key. Imported credentials never use this path.
  const extractablePrivateKey = await subtle.importKey(
    "pkcs8",
    wrapEd25519SeedPkcs8(seed.bytes),
    ED25519_ALGORITHM,
    true,
    ["sign"]
  );
  const jwk = await subtle.exportKey("jwk", extractablePrivateKey);
  if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519" || typeof jwk.x !== "string") {
    throw new Error("Web Crypto did not return an Ed25519 public key.");
  }

  const rawPublicKeyBytes = base64UrlDecode(jwk.x);
  const spkiDerBytes = wrapEd25519PublicKeySpki(rawPublicKeyBytes);
  const spkiSha256Bytes = await sha256(spkiDerBytes, subtle);

  return {
    rawPublicKeyBytes,
    spkiDerBytes,
    spkiSha256Bytes,
    spkiSha256Base64Url: base64UrlEncode(spkiSha256Bytes)
  };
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
  subtle: Ed25519SubtleCrypto = requireSubtleCrypto()
): Promise<Uint8Array> {
  const signature = await subtle.sign(ED25519_ALGORITHM, key, message);
  return new Uint8Array(signature);
}

export async function detectEd25519Capability(
  subtle: Ed25519SubtleCrypto | null = globalThis.crypto?.subtle ?? null
): Promise<Ed25519Capability> {
  if (subtle === null) {
    return { status: "unsupported", reason: "missing-web-crypto" };
  }

  try {
    const seed = { bytes: new Uint8Array(32), normalizedHex: "00".repeat(32) };
    const key = await importEd25519SigningKey(seed, subtle);
    const publicKey = await deriveEd25519PublicKey(seed, subtle);
    const signature = await signEd25519Bytes(
      key,
      new TextEncoder().encode("nmr-gui-ed25519-capability"),
      subtle
    );
    return signature.byteLength === 64 &&
      publicKey.rawPublicKeyBytes.byteLength === 32 &&
      publicKey.spkiSha256Bytes.byteLength === 32
      ? { status: "supported" }
      : { status: "unsupported", reason: "ed25519-unavailable" };
  } catch {
    return { status: "unsupported", reason: "ed25519-unavailable" };
  }
}

export function mapEd25519CapabilityToAuthState(
  capability: Ed25519Capability
): "ready" | "unsupported-browser" {
  return capability.status === "supported" ? "ready" : "unsupported-browser";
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

function requireSubtleCrypto(): Ed25519SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (subtle === undefined) {
    throw new Error("Web Crypto is not available in this browser.");
  }
  return subtle;
}
