import { describe, expect, it } from "vitest";
import { readProviderConditionCatalog } from "../../../src/api/provider-condition-catalog";

const fixture = () => ({ version: 1, conditions: Object.fromEntries(
  ["retrying", "reconciling", "held"].map((name) => [name, {
    code: `test_${name}`, message: `Explanation ${name}`, next_action: `Action ${name}`
  }])
) });

describe("API-owned provider condition catalog admission", () => {
  it("uses published codes and prose rather than locally inferred meanings", () => {
    const catalog = readProviderConditionCatalog(fixture());
    expect(catalog.get("test_held")).toEqual({ code: "test_held", message: "Explanation held", next_action: "Action held" });
    expect(catalog.get("unrecognized_condition")).toBeUndefined();
  });

  it.each([
    undefined,
    { ...fixture(), version: 2 },
    { version: 1, conditions: { ...fixture().conditions, held: { code: "INVALID CODE", message: "Explanation", next_action: "Action" } } },
    { version: 1, conditions: { ...fixture().conditions, held: { code: "test_held", message: "Explanation", next_action: 12 } } },
    { ...fixture(), inferred_policy: true },
    { version: 1, conditions: {} },
    { version: 1, conditions: { ...fixture().conditions, extra: {} } },
    { version: 1, conditions: { ...fixture().conditions, held: { code: "test_held", message: " ", next_action: "Action" } } },
    { version: 1, conditions: { ...fixture().conditions, held: { code: "test_retrying", message: "Explanation", next_action: "Action" } } },
    { version: 1, conditions: { ...fixture().conditions, held: { code: "test_held", message: "Explanation", next_action: "Action", retry: true } } }
  ])("rejects malformed or unsupported catalogs: %j", (value) => {
    expect(() => readProviderConditionCatalog(value)).toThrow(/provider condition catalog/);
  });
});
