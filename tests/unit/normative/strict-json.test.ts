import { describe, expect, it } from "vitest";

import {
  DuplicateJsonObjectNameError,
  parseJsonWithUniqueObjectNames
} from "../../../src/protocol/strict-json";

describe("strict JSON parsing", () => {
  it("rejects duplicate names at any object depth", () => {
    expect(() => parseJsonWithUniqueObjectNames('{"outer":[{"x":1,"x":2}]}'))
      .toThrow(DuplicateJsonObjectNameError);
  });

  it("inspects deeply nested valid JSON without consuming the JavaScript stack", () => {
    const depth = 20_000;
    const text = `${"[".repeat(depth)}{"value":1}${"]".repeat(depth)}`;

    expect(parseJsonWithUniqueObjectNames(text)).toBeDefined();
  });
});
