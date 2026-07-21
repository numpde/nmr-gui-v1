import SmilesDrawer from "smiles-drawer";

const MAX_DEPICTABLE_SMILES_CODE_UNITS = 1_024;
const DEPICTION_FONT_FAMILY = "Arial, Helvetica, sans-serif";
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

/** Render one candidate without invoking SmilesDrawer's DOM-scanning helpers. */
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
    width: 480,
    height: 300,
    scale: 0,
    debug: false,
    fontFamily: DEPICTION_FONT_FAMILY,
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

// The dependency build projects SmilesDrawer's molecule-label CSS into SVG
// attributes. Recheck that build-time contract before exposing its DOM output.
function requireCspSafeDepiction(svg: SVGSVGElement): void {
  if (svg.querySelector("style, [style]") !== null || svg.hasAttribute("style")) {
    throw new Error("SmilesDrawer returned a depiction with inline styles.");
  }
  for (const label of svg.querySelectorAll(".element")) {
    if (
      label.getAttribute("font-family") !== DEPICTION_FONT_FAMILY ||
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
      subscript.getAttribute("font-family") !== DEPICTION_FONT_FAMILY ||
      subscript.getAttribute("font-size") !== `${DEPICTION_SUBSCRIPT_SIZE_PT}pt`
    ) {
      throw new Error("SmilesDrawer returned an unformatted atom subscript.");
    }
  }
}
