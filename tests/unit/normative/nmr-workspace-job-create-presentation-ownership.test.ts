import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);
const projectionSource = readFileSync(
  new URL("../../../src/features/workspace/WorkspaceProjection.tsx", import.meta.url),
  "utf8"
);
const jobCreatePanelSource = readFileSync(
  new URL(
    "../../../src/features/workspace/JobCreatePanel.tsx",
    import.meta.url
  ),
  "utf8"
);
const jobCreateRecoverySource = readFileSync(
  new URL(
    "../../../src/features/workspace/JobCreateUnconfirmedRecovery.tsx",
    import.meta.url
  ),
  "utf8"
);
const jobCreateModelSource = readFileSync(
  new URL(
    "../../../src/features/workspace/job-create-panel-model.ts",
    import.meta.url
  ),
  "utf8"
);
const jobCreateCoordinatorSource = readFileSync(
  new URL(
    "../../../src/features/workspace/coordinators/job-create-coordinator.ts",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace Job-create presentation ownership", () => {
  it("delegates capability-free Job-create presentation", () => {
    expect(projectionSource).toContain("<JobCreatePanel");
    expect(projectionSource).toContain("jobCreatePanelModel(");
    expect(workspaceSource).not.toContain("WorkspaceControls");
    expect(workspaceSource).not.toContain('aria-label="Create job"');
    expect(workspaceSource).not.toContain("function JobCreateResultView");
    expect(workspaceSource).not.toContain("function jobCreateCommandLabel");
    expect(workspaceSource).not.toContain(
      "function jobCreateStartBlockedMessage"
    );
    for (const obsolete of [
      "jobCreateNextActionRef",
      "jobCreateEditingRef",
      "jobCreateRecoveryStatusRef",
      "jobCreateActionGroupRef",
      "signingCredential=",
      "signingCredential:"
    ]) {
      expect(workspaceSource).not.toContain(obsolete);
    }
    expect(workspaceSource).toContain("function submitJobCreate");
    expect(workspaceSource).not.toContain("function executeJobCreateSigning");
    expect(workspaceSource).toContain("ports.runJobCreate");
    expect(workspaceSource).toContain("jobCreateController");
    expect(jobCreateCoordinatorSource).toContain("await runJobCreate(");
  });

  it("keeps Job-create components projection-only", () => {
    for (const source of [jobCreatePanelSource, jobCreateRecoverySource]) {
      for (const forbidden of [
        "JobCreateWorkflow",
        "PreparedJobCreateAttempt",
        "JobCreateRetryDecision",
        "JobCreateObservationState",
        "JobCreateObservationDecision",
        "CredentialSessionController",
        "WorkspacePorts",
        "SignedRequestRuntime"
      ]) {
        expect(source).not.toContain(forbidden);
      }
    }
    const exportedViews = jobCreateModelSource.slice(
      jobCreateModelSource.indexOf("export type JobCreateDraftView"),
      jobCreateModelSource.indexOf("export type JobCreatePanelModelInput")
    );
    expect(exportedViews).not.toMatch(
      /\b(body|url|attempt|workflow|signingKey)\s*:/
    );
  });
});
