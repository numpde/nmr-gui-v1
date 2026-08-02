import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace analysis-discovery ownership", () => {
  it("keeps AnalysisKind and AnalysisProvider state behind controllers", () => {
    expect(workspaceSource).toContain("useAnalysisKindController");
    expect(workspaceSource).toContain("useAnalysisProviderController");
    expect(workspaceSource).toContain("analysisProviderController.itemsForScope");
    expect(workspaceSource).toContain("const currentAnalysisKindSelection =");
    expect(workspaceSource).toContain("analysisKindController.selectionTarget(");
    expect(workspaceSource).toContain(
      "scope: currentProjectScope,\n    analysisKindSelectionAdmitted"
    );
    expect(workspaceSource).not.toContain("analysisKindSelectionIsAdmitted");
    expect(workspaceSource).not.toContain("analysisProviderDiscoveryScope");
    expect(workspaceSource).not.toContain("sameAnalysisProviderRequestScope");
    for (const cell of [
      "usePublishedState<AnalysisKindDiscoveryState>",
      "usePublishedState<AnalysisProviderDiscoveryState>"
    ]) {
      expect(workspaceSource).not.toContain(cell);
    }
    for (const operation of [
      "publishAnalysisKindDiscovery",
      "publishAnalysisProviderDiscovery",
      "admitAnalysisKindSelection",
      "analysisKindDiscoveryUpdateFromResult",
      "analysisKindItemsForScope",
      "runningAnalysisKindDiscovery",
      "startAnalysisProviderDiscovery",
      "completeAnalysisProviderDiscovery",
      "analysisProviderItemsForScope"
    ]) {
      expect(workspaceSource).not.toContain(operation);
    }

    const renderedScopeStart = workspaceSource.indexOf(
      "const currentProjectScope ="
    );
    const componentReturn = workspaceSource.indexOf(
      "\n  return (",
      renderedScopeStart
    );
    expect(renderedScopeStart).toBeGreaterThanOrEqual(0);
    expect(componentReturn).toBeGreaterThan(renderedScopeStart);
    const renderedScopeSource = workspaceSource.slice(
      renderedScopeStart,
      componentReturn
    );
    expect(renderedScopeSource).not.toContain("readCurrentProjectScope()");
    expect(renderedScopeSource).toContain(
      "analysisKindController.selectionTarget("
    );
    expect(renderedScopeSource).toContain(
      "analysisProviderController.itemsForScope("
    );
  });
});
