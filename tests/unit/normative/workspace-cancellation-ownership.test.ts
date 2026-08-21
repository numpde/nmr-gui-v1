import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/Workspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("Workspace cancellation ownership", () => {
  it("keeps cancellation state behind the feature controller", () => {
    expect(workspaceSource).toContain("useJobCancellationController");
    expect(workspaceSource).not.toContain(
      "usePublishedState<JobCancellationState>"
    );
    expect(workspaceSource).not.toContain("reviseJobCancellation");
    expect(workspaceSource).not.toContain("publishJobCancellation");
    expect(workspaceSource).not.toContain("job-cancellation-admission");
    expect(workspaceSource).not.toContain("job-cancellation-runtime");
  });
});
