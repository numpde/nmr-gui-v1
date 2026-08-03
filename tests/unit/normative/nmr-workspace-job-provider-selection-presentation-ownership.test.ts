import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspace = readFileSync(new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url), "utf8");
const coordinator = readFileSync(new URL("../../../src/features/workspace/coordinators/job-provider-selection-coordinator.ts", import.meta.url), "utf8");
const projection = readFileSync(new URL("../../../src/features/workspace/WorkspaceProjection.tsx", import.meta.url), "utf8");
const panel = readFileSync(new URL("../../../src/features/workspace/JobProviderSelectionPanel.tsx", import.meta.url), "utf8");

describe("Job provider-selection presentation ownership", () => {
  it("keeps projection below the workspace boundary", () => {
    expect(projection).toContain("jobProviderSelectionPanelModel(");
    expect(projection).toContain("<JobProviderSelectionPanel");
    expect(workspace).toContain("createJobProviderSelectionCoordinator");
    expect(workspace).toContain("jobProviderSelectionCoordinator.confirmExact");
    expect(coordinator).toContain("runJobProviderSelectionRead({");
    expect(coordinator).toContain("runJobProviderSelectionUpdate({");
    expect(workspace).not.toContain("runJobProviderSelectionRead({");
    expect(workspace).not.toContain("runJobProviderSelectionUpdate({");
    expect(workspace).not.toContain("WorkspaceControls");
  });

  it("keeps authority imports out of the panel", () => {
    for (const forbidden of [
      "JobProviderSelectionWorkflow", "JobProviderSelectionUnconfirmed",
      "JobProviderSelectionControllerState", "SelectedJobResourceSelection",
      "JobRequestScope", "AnalysisProviderListItem", "sameJobRequestScope",
      "sameJobProviderSelectionResource", "jobProviderSelectionComparison"
    ]) expect(panel).not.toContain(forbidden);
  });
});
