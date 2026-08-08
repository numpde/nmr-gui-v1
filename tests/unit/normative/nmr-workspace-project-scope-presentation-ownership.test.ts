import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);
const panelSource = readFileSync(
  new URL(
    "../../../src/features/workspace/ProjectScopePanel.tsx",
    import.meta.url
  ),
  "utf8"
);
const projectionSource = readFileSync(
  new URL("../../../src/features/workspace/WorkspaceProjection.tsx", import.meta.url),
  "utf8"
);

describe("NmrWorkspace Project-scope presentation ownership", () => {
  it("delegates Project and AnalysisKind rendering without target props", () => {
    expect(projectionSource).toContain("<ProjectScopePanel");
    expect(projectionSource).toContain("projectScopePanelModel(");
    expect(workspaceSource).not.toContain("WorkspaceControls");
    expect(workspaceSource).not.toContain("function ProjectDiscoveryView");
    expect(workspaceSource).not.toContain("function AnalysisKindDiscoveryView");
    expect(workspaceSource).not.toContain('aria-label="Project scope"');
    expect(workspaceSource).not.toContain("projectSelectionTarget(");
    expect(workspaceSource).not.toContain("analysisKindSelectionTarget(");
    expect(workspaceSource).toContain("createProjectReadCoordinator({");
    expect(workspaceSource).not.toContain("function runProjectDiscovery");
    expect(workspaceSource).toContain("function runAnalysisKindDiscovery");
    expect(workspaceSource).toContain("projectDirectoryController");
    expect(workspaceSource).toContain("analysisKindController");
  });

  it("keeps request and controller authority out of ProjectScopePanel", () => {
    for (const forbidden of [
      "projectSelectionTarget",
      "analysisKindSelectionTarget",
      "projectPageTarget",
      "analysisKindPageTarget",
      "ProjectSelectionTarget",
      "AnalysisKindSelectionTarget",
      "ProjectPageTarget",
      "AnalysisKindPageTarget",
      "CredentialRequestScope",
      "ProjectRequestScope",
      "ProjectDirectoryController",
      "AnalysisKindController"
    ]) {
      expect(panelSource).not.toContain(forbidden);
    }
  });
});
