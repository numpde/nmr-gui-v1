// @vitest-environment jsdom
import SmilesDrawer from "smiles-drawer";
import { afterEach, describe, expect, it, vi } from "vitest";

import { depictSmiles } from "../../../src/features/workspace/result-presentation/smiles-depiction-runtime";
import { SMILES_DEPICTION_FONT } from "../../../src/features/workspace/result-presentation/smiles-depiction-font";
import DEPICTION_CASES from "../../e2e/fixtures/molecule-structure/cases.json";

describe("SMILES depiction adapter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("does not retain the package's compatibility globals", () => {
    expect("SmilesDrawer" in window).toBe(false);
    expect("SmiDrawer" in window).toBe(false);
  });

  it("accepts package output with CSP-safe label attributes", () => {
    const rendered = cspSafeDepiction();
    const drawSvg = vi.spyOn(SmilesDrawer.SvgDrawer.prototype, "draw")
      .mockReturnValue(rendered);
    const target = svgElement("svg");

    expect(depictSmiles("C1=CC=CC=C1", target)).toBe("drawn");

    expect(drawSvg).toHaveBeenCalledWith(expect.anything(), null, "light");
    expect(target.getAttribute("viewBox")).toBe("0 0 480 300");
    expect(target.getAttribute("preserveAspectRatio")).toBe("xMidYMid meet");
    expect(target.querySelector("style, [style]")).toBeNull();
    expect(target.querySelector(".element")?.getAttribute("font-family"))
      .toBe(SMILES_DEPICTION_FONT.family);
    expect(target.querySelector(".element")?.getAttribute("font-size"))
      .toBe("11pt");
    expect(target.querySelector(".sub")?.getAttribute("font-size"))
      .toBe("3pt");
    expect(target.querySelector("g")?.getAttribute("transform"))
      .toBe("translate(-12.5 4.2e-7)");
  });

  it("admits the pinned renderer output for the production regression molecule", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const target = svgElement("svg");

    expect(depictSmiles(
      DEPICTION_CASES["boron-regression"],
      target
    )).toBe("drawn");

    expect(target.querySelectorAll(".element").length).toBeGreaterThan(0);
    expect(target.querySelector("style, [style]")).toBeNull();
    const [, , viewBoxWidth, viewBoxHeight] = target
      .getAttribute("viewBox")!
      .split(/\s+/)
      .map(Number);
    expect(viewBoxWidth).toBeGreaterThan(viewBoxHeight!);
    for (const label of target.querySelectorAll(".element")) {
      expect(label.getAttribute("font-family"))
        .toBe(SMILES_DEPICTION_FONT.family);
      expect(label.getAttribute("font-size")).toBe("11pt");
      expect(label.parentElement?.getAttribute("transform")).toMatch(/^translate\(/);
    }
  });

  it("bounds depiction work before invoking the third-party parser", () => {
    const target = svgElement("svg");

    expect(depictSmiles("C".repeat(1_025), target)).toBe("too-large");
    expect(target.childNodes).toHaveLength(0);
  });

  it("reports a candidate rejected by the parser without rendering it", () => {
    const target = svgElement("svg");

    expect(depictSmiles("C(C)(C)(C", target)).toBe("parser-rejected");
    expect(target.childNodes).toHaveLength(0);
  });

  it("does not misclassify drawing failures as parser rejection", () => {
    const target = svgElement("svg");
    vi.spyOn(SmilesDrawer.SvgDrawer.prototype, "draw")
      .mockImplementation(() => {
        throw new Error("test drawing failure");
      });

    expect(() => depictSmiles("C1=CC=CC=C1", target))
      .toThrow("test drawing failure");
  });

  it("rejects new third-party inline styles before touching the live SVG", () => {
    const rendered = cspSafeDepiction();
    rendered.querySelector("g")?.setAttribute("style", "filter: blur(2px)");
    vi.spyOn(SmilesDrawer.SvgDrawer.prototype, "draw")
      .mockReturnValue(rendered);
    const target = svgElement("svg");

    expect(() => depictSmiles("C1=CC=CC=C1", target))
      .toThrow("SmilesDrawer returned a depiction with inline styles.");
    expect(target.childNodes).toHaveLength(0);
  });

  it("rejects labels that lost their build-owned presentation attributes", () => {
    const rendered = cspSafeDepiction();
    rendered.querySelector(".element")?.removeAttribute("font-size");
    vi.spyOn(SmilesDrawer.SvgDrawer.prototype, "draw")
      .mockReturnValue(rendered);
    const target = svgElement("svg");

    expect(() => depictSmiles("C1=CC=CC=C1", target))
      .toThrow("SmilesDrawer returned an unpositioned atom label.");
    expect(target.childNodes).toHaveLength(0);
  });
});

function cspSafeDepiction(): SVGSVGElement {
  const svg = svgElement("svg");
  svg.setAttribute("viewBox", "0 0 480 300");

  const group = svgElement("g");
  group.setAttribute("transform", "translate(-12.5 4.2e-7)");
  const label = svgElement("text");
  label.setAttribute("class", "element");
  label.setAttribute("font-family", SMILES_DEPICTION_FONT.family);
  label.setAttribute("font-size", "11pt");
  const subscript = svgElement("tspan");
  subscript.setAttribute("class", "sub");
  subscript.setAttribute("font-family", SMILES_DEPICTION_FONT.family);
  subscript.setAttribute("font-size", "3pt");
  label.appendChild(subscript);
  group.appendChild(label);
  svg.append(group);
  return svg;
}

function svgElement<K extends keyof SVGElementTagNameMap>(
  name: K
): SVGElementTagNameMap[K] {
  return document.createElementNS("http://www.w3.org/2000/svg", name);
}
