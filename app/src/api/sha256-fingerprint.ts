export async function sha256Fingerprint(
  value: string | Uint8Array
): Promise<string> {
  const source =
    typeof value === "string" ? new TextEncoder().encode(value) : value;
  const digestInput = new Uint8Array(source.byteLength);
  digestInput.set(source);
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    digestInput.buffer
  );
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return `sha256:${hex}`;
}
