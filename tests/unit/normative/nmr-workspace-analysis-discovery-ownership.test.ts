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
  });
});
