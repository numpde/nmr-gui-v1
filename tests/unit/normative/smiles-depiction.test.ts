// @vitest-environment jsdom
import SmilesDrawer from "smiles-drawer";
import { afterEach, describe, expect, it, vi } from "vitest";

import { depictSmiles } from "../../../src/features/workspace/result-presentation/smiles-depiction-runtime";

describe("SMILES depiction adapter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not retain the package's compatibility globals", () => {
    expect("SmilesDrawer" in window).toBe(false);
    expect("SmiDrawer" in window).toBe(false);
  });

  it("renders a parsed molecule into the supplied SVG", () => {
    const target = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    document.body.appendChild(target);

    expect(depictSmiles("C1=CC=CC=C1", target)).toBe("drawn");

    expect(target.getAttribute("viewBox")).toMatch(/\S+ \S+ \S+ \S+/);
    expect(target.querySelectorAll("line, path, polygon").length).toBeGreaterThan(0);
  });

  it("bounds depiction work before invoking the third-party parser", () => {
    const target = document.createElementNS("http://www.w3.org/2000/svg", "svg");

    expect(depictSmiles("C".repeat(1_025), target)).toBe("too-large");
    expect(target.childElementCount).toBe(0);
  });

  it("reports a candidate rejected by the parser without rendering it", () => {
    const target = document.createElementNS("http://www.w3.org/2000/svg", "svg");

    expect(depictSmiles("C(C)(C)(C", target)).toBe("parser-rejected");
    expect(target.childElementCount).toBe(0);
  });

  it("does not misclassify drawing failures as parser rejection", () => {
    const target = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    vi.spyOn(SmilesDrawer.SvgDrawer.prototype, "draw")
      .mockImplementation(() => {
        throw new Error("test drawing failure");
      });

    expect(() => depictSmiles("C1=CC=CC=C1", target))
      .toThrow("test drawing failure");
  });
});
