import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace description-update ownership", () => {
  it("keeps description-update state behind the feature controller", () => {
    expect(workspaceSource).toContain("useJobDescriptionUpdateController");
    expect(workspaceSource).not.toContain(
      "usePublishedState<JobDescriptionUpdateState>"
    );
    expect(workspaceSource).not.toContain("reviseJobDescriptionUpdate");
    expect(workspaceSource).not.toContain(
      "function transitionJobDescriptionUpdate"
    );
    expect(workspaceSource).not.toContain("job-description-update-runtime");
  });
});
