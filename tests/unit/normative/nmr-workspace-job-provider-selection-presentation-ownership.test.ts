import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspace = readFileSync(new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url), "utf8");
const controlsStart = workspace.indexOf("function WorkspaceControls(");
const controls = workspace.slice(controlsStart, workspace.indexOf("function credentialCanSign(", controlsStart));
const panel = readFileSync(new URL("../../../src/features/workspace/JobProviderSelectionPanel.tsx", import.meta.url), "utf8");

describe("Job provider-selection presentation ownership", () => {
  it("keeps the model and commands inside the job-scoped lazy boundary", () => {
    expect(workspace).toContain("jobProviderSelectionPanelModel({");
    expect(workspace).toContain("const jobScopedPanels = () =>");
    expect(workspace).toContain("<JobProviderSelectionPanel");
    expect(workspace).toContain("runSelectedJobProviderSelectionUpdate");
    expect(controls).not.toContain("JobProviderSelectionWorkflow");
    expect(controls).not.toContain("JobProviderSelectionUnconfirmed");
    expect(controls).not.toContain("JobProviderSelectionControllerState");
    expect(controls).not.toContain("AnalysisProviderListItem");
    expect(controls).not.toMatch(/on(?:Read|Begin|SetDraft|Preview|Cancel|Confirm)JobProviderSelection/);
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
