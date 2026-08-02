import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url),
  "utf8"
);
const panelSource = readFileSync(
  new URL(
    "../../../src/features/workspace/SelectedJobDetailsPanel.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace selected-Job details presentation ownership", () => {
  it("delegates detached selected-Job and description presentation", () => {
    expect(workspaceSource).toContain("<SelectedJobDetailsPanel");
    expect(workspaceSource).toContain("selectedJobDetailsPanelModel({");
    expect(workspaceSource).not.toContain("function SelectedJobDetails");
    expect(workspaceSource).not.toContain("function JobDescriptionRecoveryPanel");
    expect(workspaceSource).not.toContain("function JobDescriptionRecoveryAction");
    expect(workspaceSource).not.toContain("JOB_UPDATE_DESCRIPTION_HINT");
    expect(workspaceSource).toContain("function updateSelectedJobDescription");
    expect(workspaceSource).toContain("function readSelectedJobDetails");
    expect(workspaceSource).toContain("jobDescriptionUpdateController");
    expect(workspaceSource).toContain("jobDirectoryController");
  });

  it("keeps description workflow authority out of WorkspaceControls", () => {
    const controlsStart = workspaceSource.indexOf("function WorkspaceControls(");
    const controlsEnd = workspaceSource.indexOf(
      "function credentialCanSign(",
      controlsStart
    );
    expect(controlsStart).toBeGreaterThanOrEqual(0);
    expect(controlsEnd).toBeGreaterThan(controlsStart);
    const controls = workspaceSource.slice(controlsStart, controlsEnd);
    for (const forbidden of [
      "SelectedJobDetailReadState",
      "JobDescriptionUpdateState",
      "JobDescriptionPreparing",
      "JobDescriptionUnconfirmed",
      "JobDescriptionNotTracked",
      "JobDescriptionRecovery",
      "jobDescriptionUpdateMatchesTarget"
    ]) {
      expect(controls).not.toContain(forbidden);
    }
  });

  it("keeps request and controller authority out of the panel", () => {
    for (const forbidden of [
      "SelectedJobState",
      "SelectedJobDetailReadState",
      "JobDescriptionUpdateState",
      "JobDescriptionUpdateAttempt",
      "JobDescriptionUpdateTarget",
      "JobRequestScope",
      "ProjectRequestScope",
      "JobDescriptionUpdateController",
      "JobDirectoryController",
      "WorkspacePorts",
      "SignedRequestRuntime"
    ]) {
      expect(panelSource).not.toContain(forbidden);
    }
  });
});
