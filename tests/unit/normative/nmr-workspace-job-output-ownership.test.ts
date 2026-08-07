import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(new URL("../../../src/features/workspace/NmrWorkspace.tsx", import.meta.url), "utf8");
const projectionSource = readFileSync(new URL("../../../src/features/workspace/WorkspaceProjection.tsx", import.meta.url), "utf8");
const executionPanelSource = readFileSync(new URL("../../../src/features/workspace/ExecutionAttemptsPanel.tsx", import.meta.url), "utf8");
const resultsPanelSource = readFileSync(new URL("../../../src/features/workspace/AnalysisResultsPanel.tsx", import.meta.url), "utf8");
const analysisResultCoordinatorSource = readFileSync(new URL("../../../src/features/workspace/coordinators/analysis-result-read-coordinator.ts", import.meta.url), "utf8");
const executionAttemptCoordinatorSource = readFileSync(new URL("../../../src/features/workspace/coordinators/execution-attempt-read-coordinator.ts", import.meta.url), "utf8");

describe("workspace Job-output ownership", () => {
  it("keeps output state behind controllers and projects it beneath the boundary", () => {
    expect(workspaceSource).toContain("useAnalysisResultController");
    expect(workspaceSource).toContain("useExecutionAttemptController");
    expect(projectionSource).toContain("executionAttemptsPanelModel(");
    expect(projectionSource).toContain("analysisResultsPanelModel(");
    expect(projectionSource).toContain("<ExecutionAttemptsPanel");
    expect(projectionSource).toContain("<AnalysisResultsPanel");
    expect(analysisResultCoordinatorSource).toContain("beginResultReadRef");
    expect(analysisResultCoordinatorSource).toContain("runJobAnalysisResultList");
    expect(analysisResultCoordinatorSource).toContain("runJobAnalysisResultRead");
    expect(workspaceSource).toContain("useAnalysisResultController");
    expect(workspaceSource).toContain("analysisResultReadCoordinator");
    expect(workspaceSource).not.toContain("openAnalysisResultRef");
    expect(workspaceSource).toContain("useExecutionAttemptController");
    expect(workspaceSource).toContain("executionAttemptReadCoordinator");
    expect(executionAttemptCoordinatorSource).toContain("runJobExecutionAttemptList");
    expect(workspaceSource).not.toContain("runExecutionAttemptListForSelectedJob");
    expect(workspaceSource).not.toContain("WorkspaceControls");
  });

  it("keeps state and target types out of output panels", () => {
    for (const source of [executionPanelSource, resultsPanelSource]) {
      for (const forbidden of [
        "SelectedJobResourceSelection", "JobRequestScope",
        "ExecutionAttemptListState", "ExecutionAttemptPageTarget",
        "AnalysisResultListState", "AnalysisResultReadState",
        "AnalysisResultPageTarget", "AnalysisResultReadTarget"
      ]) expect(source).not.toContain(forbidden);
    }
  });
});
