import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);
const executionPanelSource = readFileSync(
  new URL("../../../src/features/workspace/ExecutionAttemptsPanel.tsx", import.meta.url),
  "utf8"
);
const resultsPanelSource = readFileSync(
  new URL("../../../src/features/workspace/AnalysisResultsPanel.tsx", import.meta.url),
  "utf8"
);

describe("NmrWorkspace Job-output ownership", () => {
  it("keeps output state behind the two feature controllers", () => {
    expect(workspaceSource).toContain("useAnalysisResultController");
    expect(workspaceSource).toContain("useExecutionAttemptController");
    expect(workspaceSource).toContain("executionAttemptsPanelModel({");
    expect(workspaceSource).toContain("analysisResultsPanelModel({");
    expect(workspaceSource).toContain("<ExecutionAttemptsPanel");
    expect(workspaceSource).toContain("<AnalysisResultsPanel");
    expect(workspaceSource).toContain("beginResultReadRef");
    expect(workspaceSource).toContain("openAnalysisResultRef");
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
    const controls = workspaceSource.slice(workspaceSource.indexOf("function WorkspaceControls("));
    for (const type of [
      "currentJobScope",
      "selectedJobState",
      "SelectedJobResourceSelection",
      "ExecutionAttemptListState",
      "ExecutionAttemptPageTarget",
      "AnalysisResultListState",
      "AnalysisResultReadState",
      "AnalysisResultPageTarget",
      "AnalysisResultReadTarget"
    ]) {
      expect(controls).not.toContain(type);
    }
    for (const source of [executionPanelSource, resultsPanelSource]) {
      for (const forbidden of [
        "SelectedJobResourceSelection",
        "JobRequestScope",
        "ExecutionAttemptListState",
        "ExecutionAttemptPageTarget",
        "AnalysisResultListState",
        "AnalysisResultReadState",
        "AnalysisResultPageTarget",
        "AnalysisResultReadTarget"
      ]) {
        expect(source).not.toContain(forbidden);
      }
    }
  });
});
