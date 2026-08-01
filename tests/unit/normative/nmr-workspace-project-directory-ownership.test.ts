import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const workspaceSource = readFileSync(
  new URL(
    "../../../src/features/workspace/NmrWorkspace.tsx",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace Project-directory ownership", () => {
  it("keeps Project discovery and selection behind one controller", () => {
    expect(workspaceSource).toContain("useProjectDirectoryController");
    expect(workspaceSource).not.toContain(
      "usePublishedState<ProjectDiscoveryState>"
    );
    expect(workspaceSource).not.toContain(
      "usePublishedState<ProjectSelectionTarget | undefined>"
    );
    for (const operation of [
      "publishProjectDiscovery",
      "publishProjectSelection",
      "admitProjectSelection",
      "projectDiscoveryUpdateFromResult",
      "projectItemsForScope",
      "runningProjectDiscovery"
    ]) {
      expect(workspaceSource).not.toContain(operation);
    }
    expect(workspaceSource).not.toMatch(
      /function\s+applyProjectSelection\b/
    );
  });
});
