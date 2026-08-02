import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url),
  "utf8"
);
const panelSource = readFileSync(
  new URL(
    "../../../src/features/workspace/JobCancellationPanel.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace Job-cancellation presentation ownership", () => {
  it("delegates cancellation projection and rendering", () => {
    expect(workspaceSource).toContain("jobCancellationPanelModel({");
    expect(workspaceSource).toContain("<JobCancellationPanel");
    expect(workspaceSource).not.toContain("function JobLifecyclePanels");
    expect(workspaceSource).toContain("buildJobCancellationUrl");
    expect(workspaceSource).toContain("ports.runJobCancellation");
    expect(workspaceSource).toContain("jobCancellationController");
  });

  it("keeps cancellation authority out of WorkspaceControls", () => {
    const start = workspaceSource.indexOf("function WorkspaceControls(");
    const end = workspaceSource.indexOf("function credentialCanSign(", start);
    const controls = workspaceSource.slice(start, end);
    for (const forbidden of [
      "JobCancellationState",
      "JobCancellationTarget",
      "JobCancellationObservation",
      "JobCancellationRetryBlock",
      "currentPrincipalRef",
      "credentialImportOpen",
      "onBeginJobCancellation",
      "onConfirmJobCancellation"
    ]) {
      expect(controls).not.toContain(forbidden);
    }
    expect(controls).toMatch(/selectedJobPanels\s*:\s*\(\)\s*=>/);
    expect(controls).toMatch(/selectedJobPanels\(\)/);
  });

  it("keeps controller and request authority out of the panel", () => {
    for (const forbidden of [
      "JobCancellationState",
      "JobCancellationAttempt",
      "JobCancellationTarget",
      "JobCancellationContext",
      "JobCancellationObservation",
      "JobCancellationRetryBlock",
      "SelectedJobState",
      "JobRequestScope",
      "ProjectRequestScope",
      "JobCancellationController",
      "WorkspacePorts",
      "SignedRequestRuntime"
    ]) {
      expect(panelSource).not.toMatch(new RegExp(`\\b${forbidden}\\b`));
    }
  });
});
