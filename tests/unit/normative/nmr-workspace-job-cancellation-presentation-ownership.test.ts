import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url), "utf8");
const projectionSource = readFileSync(new URL("../../../src/features/workspace/WorkspaceProjection.tsx", import.meta.url), "utf8");
const panelSource = readFileSync(new URL("../../../src/features/workspace/JobCancellationPanel.tsx", import.meta.url), "utf8");

describe("workspace Job-cancellation presentation ownership", () => {
  it("delegates cancellation projection and rendering", () => {
    expect(projectionSource).toContain("jobCancellationPanelModel(");
    expect(projectionSource).toContain("<JobCancellationPanel");
    expect(workspaceSource).not.toContain("WorkspaceControls");
    expect(workspaceSource).toContain("buildJobCancellationUrl");
    expect(workspaceSource).toContain("ports.runJobCancellation");
    expect(workspaceSource).toContain("jobCancellationController");
  });

  it("keeps controller and request authority out of the panel", () => {
    for (const forbidden of [
      "job-cancellation-controller", "job-cancellation-workflow",
      "job-directory-controller", "job-request-scope", "WorkspacePorts",
      "signed-request-runtime"
    ]) expect(panelSource).not.toContain(forbidden);
  });
});
