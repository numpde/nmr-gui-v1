export const CANONICAL_BASE64_PATTERN =
  "^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/][AQgw]==|[A-Za-z0-9+/]{2}[AEIMQUYcgkosw048]=)?(?![\\s\\S])";

const CANONICAL_BASE64_RE = new RegExp(CANONICAL_BASE64_PATTERN);

declare const canonicalBase64Brand: unique symbol;

export type CanonicalBase64 = Readonly<{
  encoded: string;
  decodedByteLength: number;
  [canonicalBase64Brand]: true;
}>;

export function parseCanonicalBase64(
  value: unknown
): CanonicalBase64 | undefined {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    !CANONICAL_BASE64_RE.test(value)
  ) {
    return undefined;
  }
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return Object.freeze({
    encoded: value,
    decodedByteLength: (value.length / 4) * 3 - padding
  }) as CanonicalBase64;
}

export function canonicalBase64Bytes(value: CanonicalBase64): Uint8Array {
  return Uint8Array.from(globalThis.atob(value.encoded), (character) =>
    character.charCodeAt(0)
  );
}
