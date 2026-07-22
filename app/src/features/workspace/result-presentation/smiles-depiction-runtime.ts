/**
 * Isolate third-party SMILES parsing and admit only bounded, CSP-safe SVG into
 * the live structure preview.
 */
import SmilesDrawer from "smiles-drawer";

import { SMILES_DEPICTION_FONT } from "./smiles-depiction-font";
import { SMILES_DEPICTION_VIEWPORT } from "./smiles-depiction-viewport";

const MAX_DEPICTABLE_SMILES_CODE_UNITS = 1_024;
const DEPICTION_FONT_SIZE_PT = 11;
const DEPICTION_SUBSCRIPT_SIZE_PT = 3;
const SVG_NUMBER = "[-+]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[-+]?\\d+)?";
const SVG_TRANSLATION_RE = new RegExp(
  `^translate\\(${SVG_NUMBER} ${SVG_NUMBER}\\)$`,
  "i"
);

// The package publishes compatibility globals in browsers. This adapter admits
// only its module API, so do not widen the application's runtime surface.
if (typeof window !== "undefined") {
  const packageGlobals = window as unknown as Record<string, unknown>;
  delete packageGlobals.SmilesDrawer;
  delete packageGlobals.SmiDrawer;
}

/**
 * Render one bounded candidate without SmilesDrawer's DOM-scanning helpers.
 *
 * Size and parser rejection are expected outcomes. Renderer failures and
 * output that violates the build-owned SVG contract throw before `target` is
 * changed.
 */
export function depictSmiles(
  smiles: string,
  target: SVGSVGElement
): "drawn" | "too-large" | "parser-rejected" {
  if (smiles.length > MAX_DEPICTABLE_SMILES_CODE_UNITS) {
    return "too-large";
  }

  let graph;
  try {
    graph = SmilesDrawer.Parser.parse(smiles);
  } catch {
    return "parser-rejected";
  }
  const drawer = new SmilesDrawer.SvgDrawer({
    width: SMILES_DEPICTION_VIEWPORT.width,
    height: SMILES_DEPICTION_VIEWPORT.height,
    scale: 0,
    debug: false,
    fontFamily: SMILES_DEPICTION_FONT.family,
    fontSizeLarge: DEPICTION_FONT_SIZE_PT,
    fontSizeSmall: DEPICTION_SUBSCRIPT_SIZE_PT
  });
  const rendered = drawer.draw(graph, null, "light");
  requireCspSafeDepiction(rendered);

  const viewBox = rendered.getAttribute("viewBox");
  if (viewBox === null) {
    throw new Error("SmilesDrawer returned a depiction without a viewBox.");
  }
  target.setAttribute("viewBox", viewBox);
  target.setAttribute("preserveAspectRatio", "xMidYMid meet");
  target.replaceChildren(...Array.from(rendered.childNodes));
  return "drawn";
}

/**
 * Recheck the dependency build's CSS-to-attribute projection before exposing
 * renderer-authored DOM. Rejection prevents unsafe markup from entering the
 * page; it cannot undo a CSP violation caused while the renderer built the
 * detached SVG, so the dependency patch owns prevention.
 */
function requireCspSafeDepiction(svg: SVGSVGElement): void {
  if (svg.querySelector("style, [style]") !== null || svg.hasAttribute("style")) {
    throw new Error("SmilesDrawer returned a depiction with inline styles.");
  }
  for (const label of svg.querySelectorAll(".element")) {
    if (
      label.getAttribute("font-family") !== SMILES_DEPICTION_FONT.family ||
      label.getAttribute("font-size") !== `${DEPICTION_FONT_SIZE_PT}pt` ||
      SVG_TRANSLATION_RE.test(
        label.parentElement?.getAttribute("transform") ?? ""
      ) === false
    ) {
      throw new Error("SmilesDrawer returned an unpositioned atom label.");
    }
  }
  for (const subscript of svg.querySelectorAll(".sub")) {
    if (
      subscript.getAttribute("font-family") !== SMILES_DEPICTION_FONT.family ||
      subscript.getAttribute("font-size") !== `${DEPICTION_SUBSCRIPT_SIZE_PT}pt`
    ) {
      throw new Error("SmilesDrawer returned an unformatted atom subscript.");
    }
  }
}
