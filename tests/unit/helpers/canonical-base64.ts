import {
  parseCanonicalBase64,
  type CanonicalBase64
} from "../../../src/protocol/canonical-base64";

export function testCanonicalBase64(value: string): CanonicalBase64 {
  const canonical = parseCanonicalBase64(value);
  if (canonical === undefined) {
    throw new Error(`Invalid canonical Base64 test fixture: ${value}`);
  }
  return canonical;
}
