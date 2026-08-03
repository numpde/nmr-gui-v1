import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace Job-create ownership", () => {
  it("keeps Job-create workflow and observation behind one feature controller", () => {
    expect(workspaceSource).toContain("useJobCreateController");
    expect(workspaceSource).toContain("jobCreateController.beginSigning");
    expect(workspaceSource).toContain("jobCreateController.beginRetry");
    expect(workspaceSource).toContain("jobCreateController.beginObservation");
    expect(workspaceSource).toContain("jobCreateController.ownsObservation");
    expect(workspaceSource).not.toContain(
      "usePublishedState<JobCreateWorkflow>"
    );
    expect(workspaceSource).not.toContain(
      "usePublishedState<JobCreateObservationState>"
    );
    expect(workspaceSource).not.toContain("reviseJobCreate");
    expect(workspaceSource).not.toContain("publishJobCreateObservation");
    expect(workspaceSource).not.toContain("job-create-runtime");
    for (const helper of [
      "startJobCreateSigning",
      "endJobCreateSigningBeforeHandoff",
      "changeJobCreateTracking",
      "replaceJobCreate",
      "cancelJobCreateObservation"
    ]) {
      expect(workspaceSource).not.toContain(`function ${helper}`);
    }
    for (const obsoleteCall of [
      "beginJobCreateSigning(",
      "retryJobCreateUnchanged(",
      "recordJobCreatePreHandoffFailure(",
      "stopTrackingJobCreate(",
      "resumeTrackingJobCreate(",
      "startNewJobCreate(",
      "startDifferentJobCreate(",
      "markJobCreateAwaitingConfirmation(",
      "jobCreateController.cancelObservation(",
    ]) {
      expect(workspaceSource).not.toContain(obsoleteCall);
    }
  });
});
