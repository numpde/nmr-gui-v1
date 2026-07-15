import { describe, expect, expectTypeOf, it } from "vitest";

import {
  isResourceRef,
  requireResourceRef,
  type ResourceRef
} from "../../../src/api/resource-ref";

describe("ResourceRef", () => {
  it("admits the published resource identity grammar", () => {
    for (const value of ["project:alpha", "project2:alpha_1.-"]) {
      expect(requireResourceRef("test resource", value)).toBe(value);
    }
    for (const value of [
      undefined,
      "",
      "project",
      "project:",
      "Project:alpha",
      "project:alpha beta",
      "project:alpha\n"
    ])
      expect(isResourceRef(value)).toBe(false);
  });

  it("remains nominally distinct from unchecked text", () => {
    expectTypeOf<ResourceRef>().not.toEqualTypeOf<string>();
  });
});
