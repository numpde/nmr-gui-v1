import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);
const coordinatorSource = readFileSync(
  new URL(
    "../../../src/features/workspace/coordinators/job-create-coordinator.ts",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace Job-create ownership", () => {
  it("keeps Job-create workflow and observation behind one feature controller", () => {
    expect(workspaceSource).toContain("useJobCreateController");
    expect(workspaceSource).not.toContain("jobCreateController.beginSigning");
    expect(workspaceSource).not.toContain("jobCreateController.beginRetry");
    expect(coordinatorSource).toContain("controller.beginSigning");
    expect(coordinatorSource).toContain("controller.beginRetry");
    expect(workspaceSource).not.toContain("jobCreateController.beginObservation");
    expect(workspaceSource).not.toContain("jobCreateController.ownsObservation");
    expect(coordinatorSource).toContain("controller.beginObservation");
    expect(coordinatorSource).toContain("controller.ownsObservation");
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
