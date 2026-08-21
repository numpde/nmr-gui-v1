import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(new URL("../../../src/features/workspace/Workspace.tsx", import.meta.url), "utf8");
const panelWorkspaceSource = readFileSync(new URL("../../../src/features/workspace/PanelWorkspace.tsx", import.meta.url), "utf8");
const providerPanelSource = readFileSync(new URL("../../../src/features/workspace/AnalysisProviderDirectoryPanel.tsx", import.meta.url), "utf8");
const jobListPanelSource = readFileSync(new URL("../../../src/features/workspace/JobListPanel.tsx", import.meta.url), "utf8");

describe("workspace directory presentation ownership", () => {
  it("places directory panels in PanelWorkspace", () => {
    expect(panelWorkspaceSource).toContain("<AnalysisProviderDirectoryPanel");
    expect(panelWorkspaceSource).toContain("<JobListPanel");
    expect(workspaceSource).not.toContain("function runAnalysisProviderDiscovery");
    expect(workspaceSource).toContain("createDirectoryDiscoveryReadCoordinator");
    expect(workspaceSource).toContain("createJobListReadCoordinator({");
    expect(workspaceSource).not.toContain("function runJobListFromCurrentCredential");
    expect(workspaceSource).toContain("analysisProviderController");
    expect(workspaceSource).toContain("jobDirectoryController");
  });

  it("keeps request authority out of both panels", () => {
    for (const forbidden of [
      "AnalysisProviderDiscoveryState", "AnalysisProviderRequestScope",
      "AnalysisProviderReadTarget", "AnalysisProviderPageTarget",
      "analysisProviderDiscoveryScope", "analysisProviderItemsForScope",
      "analysisProviderPageTarget", "sameAnalysisProviderRequestScope",
      "refreshTarget"
    ]) expect(providerPanelSource).not.toContain(forbidden);
    for (const forbidden of [
      "JobListState", "JobListSuccess", "JobListPageTarget", "JobListReadTarget",
      "JobSelectionTarget", "ProjectRequestScope", "retainedJobSelectionTarget",
      "jobListPageTarget", "jobListRequestScope", "JobDirectoryController"
    ]) expect(jobListPanelSource).not.toContain(forbidden);
  });
});
