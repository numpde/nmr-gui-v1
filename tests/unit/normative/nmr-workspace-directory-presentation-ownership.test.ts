import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url),
  "utf8"
);
const providerPanelSource = readFileSync(
  new URL(
    "../../../src/features/workspace/AnalysisProviderDirectoryPanel.tsx",
    import.meta.url
  ),
  "utf8"
);
const jobListPanelSource = readFileSync(
  new URL("../../../src/features/workspace/JobListPanel.tsx", import.meta.url),
  "utf8"
);

describe("NmrWorkspace directory presentation ownership", () => {
  it("keeps provider and Job-list authority above WorkspaceControls", () => {
    expect(workspaceSource).toContain("analysisProviderDirectoryPanelModel({");
    expect(workspaceSource).toContain("jobListPanelModel({");
    expect(workspaceSource).toContain("<AnalysisProviderDirectoryPanel");
    expect(workspaceSource).toContain("<JobListPanel");
    expect(workspaceSource).not.toContain("function JobListResultView");
    expect(workspaceSource).not.toContain("function jobListMessage");
    expect(workspaceSource).toContain("function runAnalysisProviderDiscovery");
    expect(workspaceSource).toContain("function runJobListFromCurrentCredential");
    expect(workspaceSource).toContain("analysisProviderController");
    expect(workspaceSource).toContain("jobDirectoryController");

    const controlsStart = workspaceSource.indexOf("function WorkspaceControls(");
    const controlsBody = workspaceSource.indexOf(
      "  if (signingReadiness",
      controlsStart
    );
    expect(controlsStart).toBeGreaterThanOrEqual(0);
    expect(controlsBody).toBeGreaterThan(controlsStart);
    const controlsContract = workspaceSource.slice(controlsStart, controlsBody);
    for (const forbidden of [
      "AnalysisProviderDiscoveryState",
      "AnalysisProviderRequestScope",
      "AnalysisProviderReadTarget",
      "JobListState",
      "JobListPageTarget",
      "JobSelectionTarget"
    ]) {
      expect(controlsContract).not.toContain(forbidden);
    }
  });

  it("keeps request and controller authority out of both panels", () => {
    for (const forbidden of [
      "AnalysisProviderDiscoveryState",
      "AnalysisProviderRequestScope",
      "AnalysisProviderReadTarget",
      "AnalysisProviderPageTarget",
      "analysisProviderDiscoveryScope",
      "analysisProviderItemsForScope",
      "analysisProviderPageTarget",
      "sameAnalysisProviderRequestScope",
      "refreshTarget"
    ]) {
      expect(providerPanelSource).not.toContain(forbidden);
    }
    for (const forbidden of [
      "JobListState",
      "JobListSuccess",
      "JobListPageTarget",
      "JobListReadTarget",
      "JobSelectionTarget",
      "ProjectRequestScope",
      "retainedJobSelectionTarget",
      "jobListPageTarget",
      "jobListRequestScope",
      "JobDirectoryController"
    ]) {
      expect(jobListPanelSource).not.toContain(forbidden);
    }
  });
});
