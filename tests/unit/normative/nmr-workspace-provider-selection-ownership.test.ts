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
    "../../../src/features/workspace/coordinators/job-provider-selection-coordinator.ts",
    import.meta.url
  ),
  "utf8"
);

describe("NmrWorkspace provider-selection ownership", () => {
  it("keeps provider-selection state behind the feature controller", () => {
    expect(workspaceSource).toContain("useJobProviderSelectionController");
    expect(workspaceSource).not.toContain(
      "usePublishedState<JobProviderSelectionWorkflow>"
    );
    expect(workspaceSource).not.toContain(
      "usePublishedState<JobProviderSelectionUnconfirmed"
    );
    expect(workspaceSource).not.toContain("publishJobProviderSelection");
    expect(workspaceSource).not.toContain(
      "publishJobProviderSelectionRecovery"
    );
    expect(workspaceSource).not.toContain(
      "resetJobProviderSelectionContext"
    );
    expect(workspaceSource).toContain(
      "createJobProviderSelectionCoordinator"
    );
    expect(workspaceSource).not.toMatch(
      /function (read|begin|set|preview|cancel)SelectedJobProviderSelection/
    );
    expect(workspaceSource).not.toContain(
      "jobProviderSelectionController.beginEdit(candidate)"
    );
    expect(workspaceSource).not.toContain(
      "jobProviderSelectionController.replaceDraft(candidate"
    );
    expect(workspaceSource).not.toContain(
      "jobProviderSelectionController.previewDraft(candidate)"
    );
    expect(workspaceSource).not.toContain(
      "jobProviderSelectionController.cancelEdit(candidate)"
    );
    expect(workspaceSource).not.toContain("candidate.draftProviderRefs.filter");
    expect(coordinatorSource).toContain("function toggle(");
    expect(coordinatorSource).toContain("function clear(");
  });
});
