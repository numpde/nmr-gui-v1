// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { depictSmiles } from "../../../src/features/workspace/result-presentation/smiles-depiction-runtime";

describe("SMILES depiction adapter", () => {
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
});
