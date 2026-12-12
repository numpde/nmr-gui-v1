import { describe, expect, it } from "vitest";

import type { AnalysisProviderListItem } from "../../../src/api/analysis-provider-list";
import { requireJobRef } from "../../../src/api/job-ref";
import { columnJobProviderSelection } from "../../../src/features/workspace/column-job-provider-selection";
import { jobProviderSelectionPanelModel } from "../../../src/features/workspace/job-provider-selection-panel-model";
import { createJobProviderSelectionController } from "../../../src/features/workspace/job-provider-selection-controller";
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
  it.each(["same", "different", "failure"] as const)("keeps recovery feedback and exact membership after a %s read", (outcome) => {
    const controller = createJobProviderSelectionController({
      workflow: {
        status: "unconfirmed", scope: SCOPE, intendedProviderRefs: [ADVERTISED.providerRef],
        outcome: { message: "Update outcome unknown." }
      },
      recovery: null
    });
    const project = () => columnJobProviderSelection(jobProviderSelectionPanelModel({
      state: controller.read(), selection: { currentJobScope: SCOPE },
      availableProviders: [ADVERTISED], mutationDisabledReason: undefined
    }), { kind: "complete", providers: [ADVERTISED] }, { beginEditAllowed: true, showJobMembership: true });
    expect(project().state.kind).toBe("unconfirmed");
    const reading = controller.beginRead(SCOPE)!;
    expect(project().state).toMatchObject({ kind: "unknown", loading: true });
    expect(controller.beginRead(SCOPE)).toBeUndefined();
    const currentProviderRefs = outcome === "same" ? [ADVERTISED.providerRef] : [UNADVERTISED];
    controller.recordRead(reading, outcome !== "failure"
      ? { status: "success", httpStatus: 200, response: { providerRefs: currentProviderRefs } }
      : { message: "Recovery read failed." });
    const settled = project();
    if (outcome !== "failure") {
      expect(settled.state).toMatchObject({ kind: "observed", editDisabled: false });
      if (settled.state.kind !== "observed") throw new Error("Missing readback feedback.");
      expect(settled.state.selectedProviders.map(item => item.providerRef)).toEqual(currentProviderRefs);
      const panel = jobProviderSelectionPanelModel({ state: controller.read(),
        selection: { currentJobScope: SCOPE }, availableProviders: [ADVERTISED], mutationDisabledReason: undefined });
      if (panel.kind !== "visible" || panel.editor.kind !== "observed") throw new Error("Missing observed panel.");
      expect(settled.state.message).toBe(panel.editor.message);
    } else {
      expect(settled.state.kind).toBe("unconfirmed");
      expect(settled.recovery).toMatchObject({ canReconcile: true, latestReadFailure: "Recovery read failed." });
    }
  });

  it("distinguishes unknown and confirmed empty selections", () => {
    const unknown = columnJobProviderSelection(jobProviderSelectionPanelModel({
      state: { workflow: { status: "idle" }, recovery: null },
      selection: { currentJobScope: SCOPE },
      availableProviders: [ADVERTISED],
      mutationDisabledReason: undefined
    }), { kind: "complete", providers: [ADVERTISED] }, { beginEditAllowed: true, showJobMembership: true });
    const empty = columnJobProviderSelection(jobProviderSelectionPanelModel({
      state: {
        workflow: { status: "ready", scope: SCOPE, currentProviderRefs: [] },
        recovery: null
      },
      selection: { currentJobScope: SCOPE },
      availableProviders: [ADVERTISED],
      mutationDisabledReason: undefined
    }), { kind: "complete", providers: [ADVERTISED] }, { beginEditAllowed: true, showJobMembership: true });

    expect(unknown.state.kind).toBe("unknown");
    expect(empty.state).toMatchObject({ kind: "ready", selectedProviders: [] });
  });

  it("keeps unadvertised candidates and projects the complete draft selection", () => {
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
      mutationDisabledReason: undefined
    }), { kind: "complete", providers: [ADVERTISED] }, { beginEditAllowed: true, showJobMembership: true });

    expect(view.state).toMatchObject({
      kind: "editing",
      selectedProviders: [expect.objectContaining({ providerRef: ADVERTISED.providerRef })],
      saveDisabled: false
    });
    expect(view.cards).toEqual([
      expect.objectContaining({
        providerRef: ADVERTISED.providerRef,
        selected: true,
        editable: true
      }),
      expect.objectContaining({
        providerRef: UNADVERTISED,
        selected: false,
        editable: true
      })
    ]);
  });

  it("preserves selected identities when entering an unchanged edit", () => {
    for (const status of ["ready", "draft"] as const) {
      const currentProviderRefs = [ADVERTISED.providerRef, UNADVERTISED];
      const view = columnJobProviderSelection(jobProviderSelectionPanelModel({
        state: { recovery: null, workflow: status === "ready"
          ? { status, scope: SCOPE, currentProviderRefs }
          : { status, scope: SCOPE, currentProviderRefs, draftProviderRefs: currentProviderRefs } },
        selection: { currentJobScope: SCOPE }, availableProviders: [ADVERTISED], mutationDisabledReason: undefined
      }), { kind: "complete", providers: [ADVERTISED] }, { beginEditAllowed: true, showJobMembership: true });
      expect(view.state).toMatchObject({
        selectedProviders: [
          { providerRef: ADVERTISED.providerRef, label: ADVERTISED.displayName },
          { providerRef: UNADVERTISED, label: UNADVERTISED }
        ]
      });
      if (status === "draft") expect(view.state).toMatchObject({ kind: "editing", saveDisabled: true });
    }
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
      mutationDisabledReason: undefined
    }), { kind: "complete", providers: [ADVERTISED] }, { beginEditAllowed: true, showJobMembership: true });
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
        mutationDisabledReason: undefined
      }),
      { kind: "complete", providers: [ADVERTISED] },
      { beginEditAllowed: true, showJobMembership: true }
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
        mutationDisabledReason: undefined
      }),
      { kind: "complete", providers: [ADVERTISED] },
      { beginEditAllowed: true, showJobMembership: true }
    );

    expect(reading.state).toMatchObject({ kind: "unknown", loading: true });
    expect(reading.cards[0]).toMatchObject({ selected: true });
    expect(retainedRecovery.state).toMatchObject({
      kind: "ready",
      editDisabled: true,
      selectedProviders: [{ providerRef: ADVERTISED.providerRef, label: ADVERTISED.displayName }]
    });
    expect(retainedRecovery.cards[0]).toMatchObject({ selected: true, editable: false });
    expect(retainedRecovery.recovery).toMatchObject({
      jobRef: "job:other", canReconcile: false,
      retainedContext: { apiOrigin: SCOPE.apiOrigin, projectRef: SCOPE.projectRef, principalRef: SCOPE.principalRef }
    });
    expect(reconcilableRecovery.state).toEqual({ kind: "unconfirmed" });
    expect(reconcilableRecovery.recovery).toMatchObject({
      canReconcile: true, latestReadFailure: "API unavailable."
    });
  });

  it.each([
    {
      scenario: "empty directory",
      providers: [],
      currentProviderRefs: [ADVERTISED.providerRef, UNADVERTISED]
    },
    {
      scenario: "directory disjoint from the saved selection",
      providers: [ADVERTISED],
      currentProviderRefs: [UNADVERTISED]
    },
    {
      scenario: "directory partially overlapping the saved selection",
      providers: [ADVERTISED],
      currentProviderRefs: [ADVERTISED.providerRef, UNADVERTISED]
    },
    {
      scenario: "directory containing the entire saved selection",
      providers: [ADVERTISED],
      currentProviderRefs: [ADVERTISED.providerRef]
    },
    {
      scenario: "directory with an empty saved selection",
      providers: [ADVERTISED],
      currentProviderRefs: []
    }
  ])("scopes provider cards to the selected Analysis when the Job uses another kind: $scenario", ({
    providers, currentProviderRefs
  }) => {
    const model = jobProviderSelectionPanelModel({
      state: {
        workflow: {
          status: "ready",
          scope: SCOPE,
          currentProviderRefs
        },
        recovery: null
      },
      selection: { currentJobScope: SCOPE },
      availableProviders: [],
      mutationDisabledReason: undefined
    });

    for (const jobAnalysisSelectable of [true, false]) {
      const view = columnJobProviderSelection(model, {
        kind: "other-analysis",
        providers,
        jobAnalysisSelectable
      }, { beginEditAllowed: true, showJobMembership: true });

      expect(view.state).toMatchObject({
        kind: "ready",
        selectedProviders: currentProviderRefs.map((providerRef) => ({
          providerRef, label: providerRef
        })),
        editDisabled: !jobAnalysisSelectable
      });
      expect(view.cards.map((card) => card.providerRef)).toEqual(
        providers.map((provider) => provider.providerRef)
      );
      expect(view.cards).toEqual(providers.map((provider) => expect.objectContaining({
        provider,
        selected: currentProviderRefs.includes(provider.providerRef),
        editable: false
      })));
    }
  });

  it("keeps selected Provider references reachable before their metadata is loaded", () => {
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
      mutationDisabledReason: undefined
    }), { kind: "incomplete", providers: [] }, { beginEditAllowed: true, showJobMembership: true });

    expect(view.cards).toEqual([expect.objectContaining({
      providerRef: UNADVERTISED, selected: true, editable: false
    })]);
    expect(view.cards[0]?.provider).toBeUndefined();
    expect(view.state).toMatchObject({
      kind: "ready",
      selectedProviders: [expect.objectContaining({ providerRef: UNADVERTISED })],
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
      mutationDisabledReason: undefined
    }), { kind: "incomplete", providers: [ADVERTISED] }, { beginEditAllowed: true, showJobMembership: true });

    expect(draft.cards).toEqual([
      expect.objectContaining({
        provider: ADVERTISED,
        selected: true,
        editable: false
      })
    ]);
    expect(draft.state).toMatchObject({
      kind: "editing",
      saveDisabled: true
    });
  });
});

it("retains provider membership while revalidation is reading", () => {
  const view = columnJobProviderSelection(jobProviderSelectionPanelModel({
    state: { workflow: { status: "reading", scope: SCOPE, currentProviderRefs: [ADVERTISED.providerRef] }, recovery: null },
    selection: { currentJobScope: SCOPE }, availableProviders: [ADVERTISED], mutationDisabledReason: undefined
  }), { kind: "complete", providers: [ADVERTISED] }, { beginEditAllowed: true, showJobMembership: true });
  expect(view.state).toMatchObject({ kind: "unknown", loading: true,
    selectedProviders: [{ providerRef: ADVERTISED.providerRef, label: ADVERTISED.displayName }] });
});
