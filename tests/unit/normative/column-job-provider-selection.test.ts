import { describe, expect, it } from "vitest";

import type { AnalysisProviderListItem } from "../../../src/api/analysis-provider-list";
import { requireJobRef } from "../../../src/api/job-ref";
import { columnJobProviderSelection } from "../../../src/features/workspace/column-job-provider-selection";
import { jobProviderSelectionPanelModel } from "../../../src/features/workspace/job-provider-selection-panel-model";
import type { JobRequestScope } from "../../../src/features/workspace/job-request-scope";
import {
  principalRef,
  projectRef,
  providerRef
} from "../helpers/public-api-refs";

const SCOPE = {
  apiOrigin: "https://api.example.test",
  credentialRevision: 1,
  principalRef: principalRef("principal:owner"),
  projectRef: projectRef("project:alpha"),
  jobRef: requireJobRef("Provider projection Job", "job:providers")
} satisfies JobRequestScope;
const ADVERTISED: AnalysisProviderListItem = {
  providerRef: providerRef("provider:advertised"),
  displayName: "Advertised provider",
  providerDescription: "Available now",
  offeringDescription: "Reference analysis",
  lastHelloAt: "2026-08-22T12:00:00Z"
};
const UNADVERTISED = providerRef("provider:retained");

describe("columnJobProviderSelection", () => {
  it("distinguishes unknown and confirmed empty selections", () => {
    const unknown = columnJobProviderSelection(jobProviderSelectionPanelModel({
      state: { workflow: { status: "idle" }, recovery: null },
      selection: { currentJobScope: SCOPE },
      availableProviders: [ADVERTISED],
      mutationAllowed: true
    }), { kind: "complete", providers: [ADVERTISED] }, true);
    const empty = columnJobProviderSelection(jobProviderSelectionPanelModel({
      state: {
        workflow: { status: "ready", scope: SCOPE, currentProviderRefs: [] },
        recovery: null
      },
      selection: { currentJobScope: SCOPE },
      availableProviders: [ADVERTISED],
      mutationAllowed: true
    }), { kind: "complete", providers: [ADVERTISED] }, true);

    expect(unknown.state.kind).toBe("unknown");
    expect(empty.state).toMatchObject({ kind: "ready", selectedCount: 0 });
  });

  it("keeps unadvertised selections and projects the complete draft delta", () => {
    const view = columnJobProviderSelection(jobProviderSelectionPanelModel({
      state: {
        workflow: {
          status: "draft",
          scope: SCOPE,
          currentProviderRefs: [UNADVERTISED],
          draftProviderRefs: [ADVERTISED.providerRef]
        },
        recovery: null
      },
      selection: { currentJobScope: SCOPE },
      availableProviders: [ADVERTISED],
      mutationAllowed: true
    }), { kind: "complete", providers: [ADVERTISED] }, true);

    expect(view.state).toMatchObject({
      kind: "editing",
      selectedCount: 1,
      addedCount: 1,
      removedCount: 1,
      saveDisabled: false
    });
    expect(view.cards).toEqual([
      expect.objectContaining({
        providerRef: ADVERTISED.providerRef,
        selected: true,
        editable: true,
        unadvertised: false
      }),
      expect.objectContaining({
        providerRef: UNADVERTISED,
        selected: false,
        editable: true,
        unadvertised: true
      })
    ]);
  });

  it("keeps read and recovery truth ahead of cached selection", () => {
    const reading = columnJobProviderSelection(jobProviderSelectionPanelModel({
      state: {
        workflow: {
          status: "reading",
          scope: SCOPE,
          currentProviderRefs: [ADVERTISED.providerRef]
        },
        recovery: null
      },
      selection: { currentJobScope: SCOPE },
      availableProviders: [ADVERTISED],
      mutationAllowed: true
    }), { kind: "complete", providers: [ADVERTISED] }, true);
    const retainedRecovery = columnJobProviderSelection(
      jobProviderSelectionPanelModel({
        state: {
          workflow: {
            status: "ready",
            scope: SCOPE,
            currentProviderRefs: [ADVERTISED.providerRef]
          },
          recovery: {
            status: "unconfirmed",
            scope: { ...SCOPE, jobRef: requireJobRef("Other Job", "job:other") },
            intendedProviderRefs: [],
            outcome: { message: "Previous update outcome unknown." }
          }
        },
        selection: { currentJobScope: SCOPE },
        availableProviders: [ADVERTISED],
        mutationAllowed: true
      }),
      { kind: "complete", providers: [ADVERTISED] },
      true
    );
    const reconcilableRecovery = columnJobProviderSelection(
      jobProviderSelectionPanelModel({
        state: {
          workflow: {
            status: "ready",
            scope: SCOPE,
            currentProviderRefs: [ADVERTISED.providerRef]
          },
          recovery: {
            status: "unconfirmed",
            scope: SCOPE,
            intendedProviderRefs: [],
            outcome: { message: "Update outcome unknown." },
            lastReadFailure: { message: "API unavailable." }
          }
        },
        selection: { currentJobScope: SCOPE },
        availableProviders: [ADVERTISED],
        mutationAllowed: true
      }),
      { kind: "complete", providers: [ADVERTISED] },
      true
    );

    expect(reading.state).toMatchObject({ kind: "unknown", loading: true });
    expect(reading.cards[0]).toMatchObject({ selected: true });
    expect(retainedRecovery.state).toMatchObject({
      kind: "unconfirmed",
      canLoad: false
    });
    expect(reconcilableRecovery.state).toMatchObject({
      kind: "unconfirmed",
      canLoad: true,
      message: "Could not check the current providers: API unavailable. Select Load provider selection to try again."
    });
  });

  it("does not mix a different Analysis directory into Job candidates", () => {
    const model = jobProviderSelectionPanelModel({
      state: {
        workflow: {
          status: "ready",
          scope: SCOPE,
          currentProviderRefs: [UNADVERTISED]
        },
        recovery: null
      },
      selection: { currentJobScope: SCOPE },
      availableProviders: [],
      mutationAllowed: true
    });
    const view = columnJobProviderSelection(model, {
      kind: "other-analysis",
      providers: [ADVERTISED],
      jobAnalysisSelectable: true
    }, true);

    expect(view.cards.map((card) => card.providerRef)).toEqual([
      ADVERTISED.providerRef
    ]);
    expect(view.cards[0]).toMatchObject({ selected: null });
    expect(view.state).toMatchObject({
      kind: "ready",
      editDisabled: false,
      message: null
    });

    expect(columnJobProviderSelection(model, {
      kind: "other-analysis",
      providers: [ADVERTISED],
      jobAnalysisSelectable: false
    }, true).state).toMatchObject({ kind: "ready", editDisabled: true });
  });

  it("does not invent a Provider card before directory absence is proven", () => {
    const view = columnJobProviderSelection(jobProviderSelectionPanelModel({
      state: {
        workflow: {
          status: "ready",
          scope: SCOPE,
          currentProviderRefs: [UNADVERTISED]
        },
        recovery: null
      },
      selection: { currentJobScope: SCOPE },
      availableProviders: [],
      mutationAllowed: true
    }), { kind: "incomplete", providers: [] }, true);

    expect(view.cards).toEqual([]);
    expect(view.state).toMatchObject({
      kind: "ready",
      selectedCount: 1,
      editDisabled: true
    });

    const draft = columnJobProviderSelection(jobProviderSelectionPanelModel({
      state: {
        workflow: {
          status: "draft",
          scope: SCOPE,
          currentProviderRefs: [UNADVERTISED],
          draftProviderRefs: [ADVERTISED.providerRef]
        },
        recovery: null
      },
      selection: { currentJobScope: SCOPE },
      availableProviders: [ADVERTISED],
      mutationAllowed: true
    }), { kind: "incomplete", providers: [ADVERTISED] }, true);

    expect(draft.cards).toEqual([
      expect.objectContaining({
        provider: ADVERTISED,
        selected: true,
        editable: false,
        unadvertised: false
      })
    ]);
    expect(draft.state).toMatchObject({
      kind: "editing",
      saveDisabled: true
    });
  });
});
