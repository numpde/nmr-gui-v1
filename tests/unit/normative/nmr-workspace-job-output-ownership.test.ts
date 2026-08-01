import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace Job-output ownership", () => {
  it("keeps output state behind the two feature controllers", () => {
    expect(workspaceSource).toContain("useAnalysisResultController");
    expect(workspaceSource).toContain("useExecutionAttemptController");
    for (const cell of [
      "usePublishedState<ExecutionAttemptListState>",
      "usePublishedState<AnalysisResultListState>",
      "usePublishedState<AnalysisResultReadState>"
    ]) {
      expect(workspaceSource).not.toContain(cell);
    }
    for (const operation of [
      "publishExecutionAttempts",
      "publishAnalysisResults",
      "publishAnalysisResultRead",
      "runningExecutionAttemptList",
      "executionAttemptListUpdateFromResult",
      "runningAnalysisResultList",
      "analysisResultListUpdateFromResult",
      "runningAnalysisResultRead",
      "analysisResultReadStateFromResult",
      "admitAnalysisResultRead",
      "analysisResultItemsForScope"
    ]) {
      expect(workspaceSource).not.toContain(operation);
    }
  });
});
