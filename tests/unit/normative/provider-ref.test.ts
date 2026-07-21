import { describe, expect, it } from "vitest";

import { isProviderRef } from "../../../src/api/provider-ref";

describe("Provider references", () => {
  it("admits only the API-owned bounded provider identity", () => {
    expect(isProviderRef("provider:a")).toBe(true);
    expect(isProviderRef(`provider:${"a".repeat(119)}`)).toBe(true);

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
    }
  });
});
