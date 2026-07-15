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

  it("does not execute inherited array serialization hooks", () => {
    const originalToJson = Object.getOwnPropertyDescriptor(
      Array.prototype,
      "toJSON"
    );
    const originalJoin = Array.prototype.join;
    const originalSort = Array.prototype.sort;
    let hookCalls = 0;
    Object.defineProperty(Array.prototype, "toJSON", {
      configurable: true,
      value: () => {
        hookCalls += 1;
        return null;
      }
    });
    Array.prototype.join = function (...items) {
      hookCalls += 1;
      return originalJoin.apply(this, items as [string?]);
    };
    Array.prototype.sort = function (...items) {
      hookCalls += 1;
      return originalSort.apply(
        this,
        items as [((left: unknown, right: unknown) => number)?]
      );
    };
    let propertyOrder: string;
    let canonicalOrder: string;
    try {
      const value: JsonIntegerTree = [
        { zeta: jsonInteger(1), alpha: jsonInteger(2) }
      ];
      propertyOrder = serializeJsonIntegerTreeInPropertyOrder(value);
      canonicalOrder = serializeJsonIntegerTreeInCanonicalOrder(value);
    } finally {
      Array.prototype.join = originalJoin;
      Array.prototype.sort = originalSort;
      if (originalToJson === undefined) {
        delete (Array.prototype as { toJSON?: unknown }).toJSON;
      } else {
        Object.defineProperty(Array.prototype, "toJSON", originalToJson);
      }
    }

    expect(propertyOrder).toBe('[{"zeta":1,"alpha":2}]');
    expect(canonicalOrder).toBe('[{"alpha":2,"zeta":1}]');
    expect(hookCalls).toBe(0);
  });
});
