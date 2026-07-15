import { describe, expect, it } from "vitest";

import {
  isSha256Fingerprint,
  requireSha256Fingerprint,
  sha256Fingerprint
} from "../../../src/api/sha256-fingerprint";

describe("SHA-256 fingerprints", () => {
  it("constructs and admits only the API-owned canonical representation", async () => {
    const fingerprint =
      "sha256:2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";
    await expect(sha256Fingerprint("hello")).resolves.toBe(fingerprint);
    expect(requireSha256Fingerprint("fingerprint", fingerprint)).toBe(
      fingerprint
    );

    for (const value of [
      undefined,
      "",
      `SHA256:${"a".repeat(64)}`,
      `sha256:${"A".repeat(64)}`,
      `sha256:${"a".repeat(63)}`,
      `sha256:${"a".repeat(65)}`
    ]) {
      expect(isSha256Fingerprint(value)).toBe(false);
      expect(() => requireSha256Fingerprint("fingerprint", value)).toThrow(
        "fingerprint must match the API Fingerprint contract."
      );
    }
  });
});
