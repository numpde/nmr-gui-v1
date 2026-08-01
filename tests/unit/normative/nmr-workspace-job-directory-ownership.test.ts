import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace Job-directory ownership", () => {
  it("keeps list, selection, and detail state behind one controller", () => {
    expect(workspaceSource).toContain("useJobDirectoryController");
    for (const cell of [
      "usePublishedState<JobListState>",
      "usePublishedState<SelectedJobState>",
      "usePublishedState<SelectedJobDetailReadState>"
    ]) {
      expect(workspaceSource).not.toContain(cell);
    }
    expect(workspaceSource).not.toContain("type SelectedJobReadState");
    for (const operation of [
      "publishJobList",
      "reviseJobList",
      "publishSelectedJobState",
      "reviseSelectedJobState",
      "publishSelectedJobRead"
    ]) {
      expect(workspaceSource).not.toContain(operation);
    }
    for (const helper of [
      "applyJobSelection",
      "publishSelectedJobObservation",
      "convergeSelectedJobObservation"
    ]) {
      expect(workspaceSource).not.toMatch(
        new RegExp(`(?:function\\s+${helper}\\b|(?:const|let)\\s+${helper}\\s*=)`)
      );
    }
  });
});
