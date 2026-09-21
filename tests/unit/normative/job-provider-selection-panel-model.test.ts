import { describe, expect, it } from "vitest";

import type { AnalysisProviderListItem } from "../../../src/api/analysis-provider-list";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import { jobProviderSelectionPanelModel } from "../../../src/features/workspace/job-provider-selection-panel-model";
import type { JobProviderSelectionState } from "../../../src/features/workspace/job-provider-selection-workflow";
import {
  principalRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";
import { requireJobRef } from "../../../src/api/job-ref";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("Test Job", "job:first")
} satisfies JobRequestScope;
const PROVIDER: AnalysisProviderListItem = {
  providerRef: providerRef("provider:one"),
  displayName: "Provider One",
  providerDescription: "Primary provider",
  offeringDescription: "Offering",
  lastHelloAt: "2026-08-02T12:00:00Z"
};

function state(workflow: JobProviderSelectionState["workflow"]): JobProviderSelectionState {
  return { workflow, recovery: null };
}

describe("jobProviderSelectionPanelModel", () => {
  it("projects hidden, reading, draft, preview, and failure states", () => {
    expect(jobProviderSelectionPanelModel({
      state: state({ status: "idle" }),
      selection: {},
      availableProviders: [],
      mutationDisabledReason: undefined
    })).toEqual({ kind: "hidden" });

    const reading = jobProviderSelectionPanelModel({
      state: state({ status: "reading", scope: SCOPE }),
      selection: { currentJobScope: SCOPE },
      availableProviders: [PROVIDER],
      mutationDisabledReason: undefined
    });
    expect(reading).toMatchObject({
      kind: "visible",
      readAction: { state: "busy" },
      editor: { kind: "edit", disabled: true }
    });

    const draftState = state({
      status: "draft",
      scope: SCOPE,
      currentProviderRefs: [],
      draftProviderRefs: [PROVIDER.providerRef]
    });
    const draft = jobProviderSelectionPanelModel({
      state: draftState,
      selection: { currentJobScope: SCOPE },
      availableProviders: [PROVIDER],
      mutationDisabledReason: undefined
    });
    expect(draft).toMatchObject({
      kind: "visible",
      editor: {
        kind: "draft",
        candidates: [{ providerRef: PROVIDER.providerRef, selected: true }]
      }
    });
    const preview = jobProviderSelectionPanelModel({
      state: state({
        status: "preview-replace",
        scope: SCOPE,
        currentProviderRefs: [],
        intendedProviderRefs: [PROVIDER.providerRef]
      }),
      selection: { currentJobScope: SCOPE },
      availableProviders: [PROVIDER],
      mutationDisabledReason: undefined
    });
    expect(preview).toMatchObject({ editor: { kind: "preview", confirmation: "replace-all" } });
  });

  it("retains unadvertised selections and freezes a detached graph", () => {
    const selected = providerRef("provider:missing");
    const workflow = {
      status: "draft" as const,
      scope: SCOPE,
      currentProviderRefs: [selected],
      draftProviderRefs: [selected]
    };
    const model = jobProviderSelectionPanelModel({
      state: state(workflow),
      selection: { currentJobScope: SCOPE },
      availableProviders: [PROVIDER],
      mutationDisabledReason: undefined
    });
    if (model.kind !== "visible" || model.editor.kind !== "draft") {
      throw new Error("Expected a detached draft view.");
    }
    expect(model.editor.candidates).toContainEqual({
      providerRef: selected,
      label: "provider:missing",
      selected: true,
      unadvertisedSelectionSuffix: " — last hello unknown"
    });
    const sources = new Set<object>([workflow, SCOPE, PROVIDER]);
    const visit = (value: unknown): void => {
      if (typeof value !== "object" || value === null) return;
      expect(sources.has(value)).toBe(false);
      expect(Object.isFrozen(value)).toBe(true);
      for (const [key, nested] of Object.entries(value)) {
        expect(["scope", "workflow", "recovery", "target", "attempt", "currentProviderRefs", "draftProviderRefs", "intendedProviderRefs", "credentialRevision", "signingKey"].includes(key)).toBe(false);
        visit(nested);
      }
    };
    visit(model);
  });
});
