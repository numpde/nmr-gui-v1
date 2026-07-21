import SmilesDrawer from "smiles-drawer";

const MAX_DEPICTABLE_SMILES_CODE_UNITS = 1_024;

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
  target: HTMLCanvasElement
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
  const drawer = new SmilesDrawer.Drawer({
    width: 480,
    height: 300
  });
  drawer.draw(graph, target, "light");
  return "drawn";
}
