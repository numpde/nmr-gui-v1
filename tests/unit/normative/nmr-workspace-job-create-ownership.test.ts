import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url),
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
  it("keeps Job-create state transitions behind the feature controller/coordinator", () => {
    expect(workspaceSource).toContain("useJobCreateController");
    expect(workspaceSource).not.toContain("jobCreateController.beginSigning");
    expect(workspaceSource).not.toContain("jobCreateController.beginRetry");
    expect(coordinatorSource).toContain("controller.beginSigning");
    expect(coordinatorSource).toContain("controller.beginRetry");
    expect(workspaceSource).not.toContain("usePublishedState<JobCreateWorkflow>");
    expect(workspaceSource).not.toContain("reviseJobCreate");
    expect(workspaceSource).not.toContain("job-create-runtime");
  });

  it("keeps the authoritative post-create Job read in the coordinator", () => {
    expect(workspaceSource).toContain('begin: () => signedRequests.begin("job-create-read")');
    expect(coordinatorSource).toContain("readRequests.begin()");
    expect(coordinatorSource).toContain("committedJobCreateMatchesRead");
    expect(coordinatorSource).toContain("applyCommittedJobSelection");
    expect(workspaceSource).not.toContain("committedJobCreateMatchesRead(");
  });
});
