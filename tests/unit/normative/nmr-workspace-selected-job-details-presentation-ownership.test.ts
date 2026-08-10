import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url), "utf8");
const projectionSource = readFileSync(new URL("../../../src/features/workspace/WorkspaceProjection.tsx", import.meta.url), "utf8");
const panelSource = readFileSync(new URL("../../../src/features/workspace/SelectedJobDetailsPanel.tsx", import.meta.url), "utf8");

describe("workspace selected-Job presentation ownership", () => {
  it("delegates detached selected-Job and description presentation", () => {
    expect(projectionSource).toContain("<SelectedJobDetailsPanel");
    expect(projectionSource).toContain("selectedJobDetailsPanelModel(");
    expect(workspaceSource).not.toContain("WorkspaceControls");
    expect(workspaceSource).not.toContain("function SelectedJobDetails");
    expect(workspaceSource).not.toContain("function updateSelectedJobDescription");
    expect(workspaceSource).toContain(
      "saveDescription: jobDescriptionUpdateCoordinator.save"
    );
    expect(workspaceSource).not.toContain("function readSelectedJobDetails");
    expect(workspaceSource).toContain("selectedJobReadCoordinator.readExact");
    expect(workspaceSource).toContain("jobDescriptionUpdateController");
    expect(workspaceSource).toContain("jobDirectoryController");
  });

  it("keeps request and controller authority out of the panel", () => {
    for (const forbidden of [
      "selected-job-state", "job-directory-controller",
      "job-description-update-controller", "job-request-scope",
      "project-request-scope", "WorkspacePorts", "signed-request-runtime"
    ]) expect(panelSource).not.toContain(forbidden);
  });
});
