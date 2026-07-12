const JOB_REF_RANDOM_BYTES = 16;

/** Create an opaque browser-local Job identity that remains publicly navigable. */
export function createJobRef(): string {
  const crypto = globalThis.crypto;
  if (crypto === undefined) {
    throw new Error("Web Crypto random source is not available in this browser.");
  }
  const randomBytes = new Uint8Array(JOB_REF_RANDOM_BYTES);
  crypto.getRandomValues(randomBytes);
  const randomId = Array.from(randomBytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return `job:${randomId}`;
}
