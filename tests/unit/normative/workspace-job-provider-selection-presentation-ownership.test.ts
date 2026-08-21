import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspace = readFileSync(new URL("../../../src/features/workspace/Workspace.tsx", import.meta.url), "utf8");
const coordinator = readFileSync(new URL("../../../src/features/workspace/coordinators/job-provider-selection-coordinator.ts", import.meta.url), "utf8");
const panelWorkspace = readFileSync(new URL("../../../src/features/workspace/PanelWorkspace.tsx", import.meta.url), "utf8");
const panel = readFileSync(new URL("../../../src/features/workspace/JobProviderSelectionPanel.tsx", import.meta.url), "utf8");

describe("Job provider-selection presentation ownership", () => {
  it("keeps presentation below the workspace boundary", () => {
    expect(panelWorkspace).toContain("<JobProviderSelectionPanel");
    expect(workspace).toContain("createJobProviderSelectionCoordinator");
    expect(coordinator).toContain("runJobProviderSelectionRead({");
    expect(coordinator).toContain("runJobProviderSelectionUpdate({");
    expect(workspace).not.toContain("runJobProviderSelectionRead({");
    expect(workspace).not.toContain("runJobProviderSelectionUpdate({");
  });

  it("keeps authority imports out of the panel", () => {
    for (const forbidden of [
      "JobProviderSelectionWorkflow", "JobProviderSelectionUnconfirmed",
      "JobProviderSelectionState", "SelectedJobResourceSelection",
      "JobRequestScope", "AnalysisProviderListItem", "sameJobRequestScope",
      "sameJobProviderSelectionResource", "jobProviderSelectionComparison"
    ]) expect(panel).not.toContain(forbidden);
  });
});
