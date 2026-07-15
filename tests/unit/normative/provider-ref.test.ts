import { describe, expect, it } from "vitest";

import {
  isProviderRef,
  requireProviderRef
} from "../../../src/api/provider-ref";

describe("Provider references", () => {
  it("admits only the API-owned bounded provider identity", () => {
    expect(requireProviderRef("provider_ref", "provider:a")).toBe("provider:a");
    expect(
      requireProviderRef("provider_ref", `provider:${"a".repeat(119)}`)
    ).toHaveLength(128);

    for (const value of [
      undefined,
      "",
      "provider:",
      "project:one",
      "provider:one/two",
      "provider:one%2Ftwo",
      "provider:one two",
      `provider:${"a".repeat(120)}`
    ]) {
      expect(isProviderRef(value)).toBe(false);
      expect(() => requireProviderRef("provider_ref", value)).toThrow(
        "provider_ref must match the API ProviderRef contract."
      );
    }
  });
});
