import { describe, expect, it } from "vitest";

import { parseCanonicalBase64 } from "../../../src/protocol/canonical-base64";

describe("canonical Base64", () => {
  it.each([
    ["Zg==", 1],
    ["Zm8=", 2],
    ["Zm9v", 3]
  ])("admits %s and derives its decoded length", (encoded, byteLength) => {
    expect(parseCanonicalBase64(encoded)).toEqual({
      encoded,
      decodedByteLength: byteLength
    });
  });

  it.each(["", "Zh==", "Zm9=", "Zm9v\n"])(
    "rejects noncanonical encoding %j",
    (encoded) => {
      expect(parseCanonicalBase64(encoded)).toBeUndefined();
    }
  );
});
