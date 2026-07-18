import { describe, expect, it } from "vitest";

import {
  canonicalBase64Bytes,
  parseCanonicalBase64
} from "../../../src/protocol/canonical-base64";

describe("canonical Base64", () => {
  it.each([
    ["Zg==", 1],
    ["Zm8=", 2],
    ["Zm9v", 3]
  ])("admits %s and derives its decoded length", (encoded, byteLength) => {
    const parsed = parseCanonicalBase64(encoded);
    expect(parsed).toEqual({
      encoded,
      decodedByteLength: byteLength
    });
    if (parsed === undefined) throw new Error("Expected canonical Base64.");
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Array.from(canonicalBase64Bytes(parsed))).toEqual(
      Array.from(new TextEncoder().encode("foo".slice(0, byteLength)))
    );
  });

  it.each(["", "Zh==", "Zm9=", "Zm9v\n"])(
    "rejects noncanonical encoding %j",
    (encoded) => {
      expect(parseCanonicalBase64(encoded)).toBeUndefined();
    }
  );
});
