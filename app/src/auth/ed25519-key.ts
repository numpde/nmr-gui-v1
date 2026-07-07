import { base64UrlDecode, base64UrlEncode } from "./encoding";
import type { RawPrivateSeed } from "./private-seed";

const ED25519_PKCS8_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04,
  0x22, 0x04, 0x20
]);

const ED25519_SPKI_PREFIX = Uint8Array.from([
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00
]);

const ED25519_ALGORITHM = { name: "Ed25519" } as const;

export type Ed25519SubtleCrypto = Pick<
  SubtleCrypto,
  "digest" | "exportKey" | "importKey" | "sign"
>;

export type DerivedEd25519PublicKey = {
  rawPublicKeyBytes: Uint8Array;
  spkiDerBytes: Uint8Array;
  spkiSha256Bytes: Uint8Array;
  spkiSha256Base64Url: string;
};

export type Ed25519Capability =
  | { status: "supported" }
  | { status: "unsupported"; reason: "missing-web-crypto" | "ed25519-unavailable" };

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
  // Web Crypto does not expose a direct derive-public operation for Ed25519.
  // Importing this temporary key as extractable lets the browser return the
  // public JWK member; signing imports stay non-extractable.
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
  const digest = await subtle.digest("SHA-256", spkiDerBytes);
  const spkiSha256Bytes = new Uint8Array(digest);

  return {
    rawPublicKeyBytes,
    spkiDerBytes,
    spkiSha256Bytes,
    spkiSha256Base64Url: base64UrlEncode(spkiSha256Bytes)
  };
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

function requireSubtleCrypto(): Ed25519SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (subtle === undefined) {
    throw new Error("Web Crypto is not available in this browser.");
  }
  return subtle;
}
