const OPERATION_RANDOM_BYTES = 16;

export function createJobCreateOperationRef(): string {
  const crypto = globalThis.crypto;
  if (crypto === undefined) {
    throw new Error("Web Crypto random source is not available in this browser.");
  }
  const randomBytes = new Uint8Array(OPERATION_RANDOM_BYTES);
  crypto.getRandomValues(randomBytes);
  const randomId = Array.from(randomBytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return `operation:job-create:${randomId}`;
}
