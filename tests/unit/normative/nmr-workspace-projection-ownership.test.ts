import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspace = readFileSync(new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url), "utf8");
const projection = readFileSync(new URL("../../../src/features/workspace/WorkspaceProjection.tsx", import.meta.url), "utf8");

describe("workspace projection ownership", () => {
  it("removes the temporary controls shell and owns all model construction", () => {
    expect(workspace).not.toContain("WorkspaceControls");
    expect(workspace).not.toContain("jobScopedPanels");
    expect(workspace).toContain("<WorkspaceProjection");
    for (const constructor of [
      "projectScopePanelModel", "jobCreatePanelModel",
      "analysisProviderDirectoryPanelModel", "jobListPanelModel",
      "selectedJobDetailsPanelModel", "jobCancellationPanelModel",
      "jobProviderSelectionPanelModel", "executionAttemptsPanelModel",
      "analysisResultsPanelModel", "developerDetailsPanelModel"
    ]) {
      expect(projection).toContain(constructor);
      expect(workspace).not.toContain(`${constructor}(`);
    }
  });

  it("keeps orchestration authority out of the projection component", () => {
    for (const forbidden of [
      "WorkspacePorts", "SignedRequestRuntime", "createApiClient",
      "credential-session-controller", "CryptoKey",
      "ImportedSigningCredential", "AdmittedSigningCredential",
      "-controller\"", "-controller'"
    ]) expect(projection).not.toContain(forbidden);
    expect(workspace).toContain("<FeatureErrorBoundary");
    expect(workspace).toContain("<WorkspaceProjection");
  });
});
