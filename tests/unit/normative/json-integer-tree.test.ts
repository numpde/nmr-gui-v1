import { describe, expect, it } from "vitest";

import {
  jsonInteger,
  serializeJsonIntegerTreeInCanonicalOrder,
  serializeJsonIntegerTreeInPropertyOrder,
  type JsonIntegerTree
} from "../../../src/api/json-integer-tree";

describe("JSON integer tree serialization", () => {
  it("admits exactly safe integer numbers", () => {
    expect(jsonInteger(Number.MIN_SAFE_INTEGER)).toBe(Number.MIN_SAFE_INTEGER);
    expect(jsonInteger(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
    expect(Object.is(jsonInteger(-0), -0)).toBe(true);

    for (const value of [1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => jsonInteger(value)).toThrow(
        "JSON integer tree numbers must be safe integers."
      );
    }
  });

  it("makes property and canonical object ordering explicit", () => {
    const value = {
      "10": jsonInteger(10),
      "2": jsonInteger(2),
      "😀": jsonInteger(1),
      "\uE000": jsonInteger(2)
    };

    expect(serializeJsonIntegerTreeInPropertyOrder(value)).toBe(
      '{"2":2,"10":10,"😀":1,"":2}'
    );
    expect(serializeJsonIntegerTreeInCanonicalOrder(value)).toBe(
      '{"10":10,"2":2,"":2,"😀":1}'
    );
  });

  it("shares exact scalar and array rendering across both policies", () => {
    const value: JsonIntegerTree = [
      null,
      true,
      jsonInteger(-0),
      "line\nbreak",
      { value: jsonInteger(1) }
    ];
    const expected = '[null,true,0,"line\\nbreak",{"value":1}]';

    expect(serializeJsonIntegerTreeInPropertyOrder(value)).toBe(expected);
    expect(serializeJsonIntegerTreeInCanonicalOrder(value)).toBe(expected);
  });

  it("does not execute serialization hooks on input arrays", () => {
    let hookCalls = 0;
    const value: JsonIntegerTree = [
      { zeta: jsonInteger(1), alpha: jsonInteger(2) }
    ];
    if (Array.isArray(value)) {
      for (const name of ["toJSON", "join"] as const) {
        Object.defineProperty(value, name, {
          configurable: true,
          value: () => {
            hookCalls += 1;
            return name === "toJSON" ? null : "hooked";
          }
        });
      }
    }

    expect(serializeJsonIntegerTreeInPropertyOrder(value))
      .toBe('[{"zeta":1,"alpha":2}]');
    expect(serializeJsonIntegerTreeInCanonicalOrder(value))
      .toBe('[{"alpha":2,"zeta":1}]');
    expect(hookCalls).toBe(0);
  });
});
