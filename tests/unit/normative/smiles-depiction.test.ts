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

  it("uses the CSP-safe Canvas renderer for a parsed molecule", () => {
    const drawSvg = vi.spyOn(SmilesDrawer.SvgDrawer.prototype, "draw")
      .mockImplementation(() => document.createElementNS(
        "http://www.w3.org/2000/svg",
        "svg"
      ));
    const target = document.createElement("canvas");
    vi.spyOn(target, "getContext").mockReturnValue(canvasContext(target));
    vi.spyOn(window, "devicePixelRatio", "get").mockReturnValue(2);

    expect(depictSmiles("C1=CC=CC=C1", target)).toBe("drawn");

    expect(drawSvg).not.toHaveBeenCalled();
    expect(target.hasAttribute("style")).toBe(false);
    expect(target.width).toBe(960);
    expect(target.height).toBe(600);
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

function canvasContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const methods = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  const context = {
    canvas,
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    createRadialGradient: () => ({ addColorStop: vi.fn() }),
    measureText: (text: string) => ({ width: text.length * 8 })
  };
  return new Proxy(context, {
    get(target, property) {
      if (property in target) {
        return Reflect.get(target, property);
      }
      const method = methods.get(property) ?? vi.fn();
      methods.set(property, method);
      return method;
    },
    set(target, property, value) {
      return Reflect.set(target, property, value);
    }
  }) as unknown as CanvasRenderingContext2D;
}
