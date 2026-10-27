/** Owns browser entropy acquisition for opaque identifiers and signing nonces. */
export function secureRandomBytes(length: number) {
  const crypto = globalThis.crypto;
  if (crypto === undefined) throw new Error("Web Crypto random source is not available in this browser.");
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}
