import { describe, expect, it } from "vitest";
import { fitIdentifier, IDENTIFIER_ELLIPSIS } from "../../../src/ui/fit-identifier";

const segments = (text: string) => Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), item => item.segment);
const measure = (text: string) => segments(text).reduce((width, character) => width + (character === "W" ? 4 : 1), 0);

function preview(value: string, width: number) {
  const fit = fitIdentifier(value, width, measure);
  if (fit.kind !== "abbreviated") throw new Error(`Expected an abbreviated value, received ${fit.kind}.`);
  return { start: value.slice(0, fit.leadingEnd), end: value.slice(fit.trailingStart) };
}

describe("identifier fitting", () => {
  it.each(["", "job:short", "🧪", "e\u0301"])("retains a complete value that fits: %s", value => {
    expect(fitIdentifier(value, measure(value), measure)).toEqual({ kind: "full" });
  });

  it("balances visual width rather than counting characters", () => {
    const { start, end } = preview("WWWWiiiiiiiiiiiiiiiiiiii", 13);
    expect(start).toBe("W");
    expect(measure(start + IDENTIFIER_ELLIPSIS + end)).toBeLessThanOrEqual(13);
    expect(Math.abs(measure(start) - measure(end))).toBeLessThanOrEqual(measure("W"));
    expect(end.length).toBeGreaterThan(start.length);
  });

  it.each(["e\u0301", "👩‍🔬", "🇰🇪", "👍🏽"])("keeps complete graphemes at both cuts: %s", cluster => {
    const value = cluster.repeat(20);
    const { start, end } = preview(value, 9);
    expect(segments(start).every(item => item === cluster)).toBe(true);
    expect(segments(end).every(item => item === cluster)).toBe(true);
    expect(measure(start + IDENTIFIER_ELLIPSIS + end)).toBeLessThanOrEqual(9);
  });

  it("wraps instead of showing a clipped or ellipsis-only preview", () => {
    expect(fitIdentifier("WWWW", 8, measure)).toEqual({ kind: "wrapped" });
    expect(fitIdentifier("Wi", 2, measure)).toEqual({ kind: "wrapped" });
  });

  it("fits generically without interpreting namespaces or punctuation", () => {
    const value = "directory/subdirectory/document-name.txt";
    const { start, end } = preview(value, 15);
    expect(start.length).toBeGreaterThan(0);
    expect(end.length).toBeGreaterThan(0);
    expect(measure(start + IDENTIFIER_ELLIPSIS + end)).toBe(15);
  });
});
