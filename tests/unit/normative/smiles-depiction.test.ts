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

  it("draws a parsed molecule onto the supplied Canvas", () => {
    const drawCanvas = vi.spyOn(SmilesDrawer.Drawer.prototype, "draw")
      .mockImplementation(() => undefined);
    const target = document.createElement("canvas");

    expect(depictSmiles("C1=CC=CC=C1", target)).toBe("drawn");

    expect(drawCanvas).toHaveBeenCalledWith(expect.anything(), target, "light");
    expect(target.hasAttribute("style")).toBe(false);
  });

  it("bounds depiction work before invoking the third-party parser", () => {
    const target = document.createElement("canvas");

    expect(depictSmiles("C".repeat(1_025), target)).toBe("too-large");
    expect(target.width).toBe(300);
    expect(target.height).toBe(150);
  });

  it("reports a candidate rejected by the parser without rendering it", () => {
    const target = document.createElement("canvas");

    expect(depictSmiles("C(C)(C)(C", target)).toBe("parser-rejected");
    expect(target.width).toBe(300);
    expect(target.height).toBe(150);
  });

  it("does not misclassify drawing failures as parser rejection", () => {
    const target = document.createElement("canvas");
    vi.spyOn(SmilesDrawer.Drawer.prototype, "draw")
      .mockImplementation(() => {
        throw new Error("test drawing failure");
      });

    expect(() => depictSmiles("C1=CC=CC=C1", target))
      .toThrow("test drawing failure");
  });
});
