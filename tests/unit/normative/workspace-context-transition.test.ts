import { describe, expect, it } from "vitest";

import type { AnalysisKindRef } from "../../../src/api/analysis-kind-ref";
import type { JobCreateWorkflow } from "../../../src/features/workspace/job-create-workflow";
import { SIGNED_REQUEST_OWNERS } from "../../../src/features/workspace/request-lifetime";
import type { SelectedJob } from "../../../src/features/workspace/selected-job-state";
import {
  NO_WORKSPACE_CONTEXT_TRANSITION,
  FEATURE_EFFECT_MATRIX,
  REQUEST_TRANSITION_MATRIX,
  type WorkspaceContextTransition,
  type WorkspaceContextConsequence,
  workspaceContextConsequenceFeature,
  requestOwnersForTransition,
  featureRefsForTransition,
  planAnalysisKindChange,
  planApiOriginChange,
  planCredentialChange,
  planProjectChange,
  planSelectedJobChange,
  type WorkspaceContextTransitionPlan
} from "../../../src/features/workspace/workspace-context-transition";

const ANALYSIS_KIND_REF = "kind:1h" as AnalysisKindRef;

function workflow(tag: JobCreateWorkflow["tag"]): JobCreateWorkflow {
  if (tag === "editing") {
    return Object.freeze({
      tag,
      draft: Object.freeze({
        identity: null,
        analysisKindRef: null,
        description: "",
        specification: ""
      })
    });
  }
  return Object.freeze({ tag }) as JobCreateWorkflow;
}

function selectedJob(marker: string): SelectedJob {
  return Object.freeze({ marker }) as unknown as SelectedJob;
}

function expectExactOwners(
  actual: readonly string[],
  expected: readonly string[]
): void {
  expect(actual).toEqual(expected);
  expect(new Set(actual).size).toBe(actual.length);
  expect(Object.isFrozen(actual)).toBe(true);
}

function expectImmutablePlan(plan: WorkspaceContextTransitionPlan): void {
  expect(Object.isFrozen(plan)).toBe(true);
  expect(Object.isFrozen(plan.consequences)).toBe(true);
  expect(Object.isFrozen(plan.followUps)).toBe(true);
  for (const consequence of plan.consequences) {
    expect(Object.isFrozen(consequence)).toBe(true);
  }
  for (const followUp of plan.followUps) {
    expect(Object.isFrozen(followUp)).toBe(true);
  }
}

function expectedWorkspaceReset(reason: "credential-change" | "origin-change") {
  return [
    { kind: "reset-authentication-verification" },
    { kind: "reset-project-directory" },
    { kind: "reset-analysis-kind-discovery" },
    { kind: "reset-analysis-provider-discovery" },
    { kind: "reset-job-directory" },
    { kind: "reset-job-provider-selection", reason },
    { kind: "reset-job-description-update", reason },
    { kind: "reset-analysis-results" },
    { kind: "reset-execution-attempts" },
    { kind: "reset-job-cancellation" },
    { kind: "reset-job-deletion", reason },
    { kind: "reset-job-create", reason }
  ];
}

describe("workspace context transition planning", () => {
  it("classifies each planning input as a concrete transition or no-op", () => {
    const transitions: readonly WorkspaceContextTransition[] = [
      "analysis-kind-change",
      "credential-change",
      "job-change",
      "job-identity-conflict",
      "origin-change",
      "project-change"
    ];
    for (const transition of transitions) {
      expect(typeof transition).toBe("string");
    }

    expect(
      planCredentialChange(false).transition
    ).toBe("credential-change");
    expect(
      planApiOriginChange().transition
    ).toBe("origin-change");
    expect(
      planProjectChange({
        selectionChanged: true,
        projectSelected: true,
        jobCreate: workflow("editing")
      }).transition
    ).toBe("project-change");
    expect(
      planAnalysisKindChange({
        jobCreate: workflow("editing"),
        analysisKindRef: null
      }).transition
    ).toBe("analysis-kind-change");
    expect(
      planSelectedJobChange({
        targetChanged: true,
        enteredConflict: false,
        detailReadInvalidated: false,
        detailCandidate: null
      }).transition
    ).toBe("job-change");
    expect(
      planSelectedJobChange({
        targetChanged: false,
        enteredConflict: true,
        detailReadInvalidated: false,
        detailCandidate: null
      }).transition
    ).toBe("job-identity-conflict");

    expect(
      planProjectChange({
        selectionChanged: false,
        projectSelected: true,
        jobCreate: workflow("editing")
      }).transition
    ).toBe(null);
  });

  it.each([true, false])(
    "plans credential change with credentialInstalled=%s over every owner",
    (credentialInstalled) => {
      const transition = planCredentialChange(credentialInstalled);

      expectExactOwners(transition.requestOwners, SIGNED_REQUEST_OWNERS);
      expect(transition.consequences).toEqual([
        ...expectedWorkspaceReset("credential-change"),
        ...(credentialInstalled
          ? [{ kind: "ensure-job-create-identity-if-editing" }]
          : [])
      ]);
      expect(transition.followUps).toEqual([]);
      expectImmutablePlan(transition);
    }
  );

  it("plans origin change without the credential-install consequence", () => {
    const transition = planApiOriginChange();

    expectExactOwners(transition.requestOwners, SIGNED_REQUEST_OWNERS);
    expect(transition.consequences).toEqual(
      expectedWorkspaceReset("origin-change")
    );
    expect(transition.followUps).toEqual([]);
    expectImmutablePlan(transition);
  });

  it("plans the exact Project-change topology and retains its candidate", () => {
    const candidate = workflow("rejected");
    const input = Object.freeze({
      selectionChanged: true,
      projectSelected: true,
      jobCreate: candidate
    });

    const transition = planProjectChange(input);

    expectExactOwners(transition.requestOwners, [
      "job-list",
      "job-read",
      "job-provider-selection-read",
      "job-provider-selection-update",
      "job-description-update",
      "analysis-kind-list",
      "analysis-provider-list",
      "job-create",
      "execution-attempt-list",
      "result-list",
      "result-read"
    ]);
    expect(transition.consequences).toEqual([
      { kind: "reset-job-directory" },
      { kind: "reset-job-provider-selection", reason: "project-change" },
      { kind: "clear-resolved-job-description-update" },
      { kind: "reset-analysis-results" },
      { kind: "reset-execution-attempts" },
      { kind: "clear-job-cancellation-feedback-outside-current-scope" },
      { kind: "reset-analysis-kind-discovery" },
      { kind: "reset-analysis-provider-discovery" },
      { kind: "clear-job-deletion-feedback-outside-current-scope" },
      {
        kind: "set-job-create-analysis-kind",
        candidate,
        analysisKindRef: null
      }
    ]);
    expect(transition.followUps).toEqual([
      { kind: "refresh-analysis-kinds" },
      { kind: "refresh-jobs" }
    ]);
    const scopeEdit = transition.consequences.at(-1);
    expect(scopeEdit).toMatchObject({ candidate });
    expect(scopeEdit?.kind).toBe("set-job-create-analysis-kind");
    if (scopeEdit?.kind !== "set-job-create-analysis-kind") return;
    expect(scopeEdit.candidate).toBe(candidate);
    expect(input.jobCreate).toBe(candidate);
    expectImmutablePlan(transition);
  });

  it("makes unchanged Project selection an immutable no-op", () => {
    const transition = planProjectChange({
      selectionChanged: false,
      projectSelected: true,
      jobCreate: workflow("editing")
    });

    expect(transition).toBe(NO_WORKSPACE_CONTEXT_TRANSITION);
    expectExactOwners(transition.requestOwners, []);
    expect(transition.consequences).toEqual([]);
    expect(transition.followUps).toEqual([]);
    expectImmutablePlan(transition);
  });

  it("does not invent Project work for an ineligible Job-create workflow", () => {
    const transition = planProjectChange({
      selectionChanged: true,
      projectSelected: false,
      jobCreate: workflow("unconfirmed")
    });

    expect(transition.consequences).not.toContainEqual({
      kind: "set-job-create-analysis-kind",
      analysisKindRef: null
    });
    expect(transition.followUps).toEqual([]);
  });

  it.each(["editing", "rejected", "committed"] as const)(
    "retains the exact %s Job-create candidate for AnalysisKind changes",
    (tag) => {
      const candidate = workflow(tag);
      const input = Object.freeze({
        jobCreate: candidate,
        analysisKindRef: ANALYSIS_KIND_REF
      });

      const transition = planAnalysisKindChange(input);

      expectExactOwners(transition.requestOwners, [
        "job-create",
        "analysis-provider-list"
      ]);
      expect(transition.consequences[0]).toEqual({
        kind: "reset-analysis-provider-discovery"
      });
      const edit = transition.consequences[1];
      expect(edit?.kind).toBe("set-job-create-analysis-kind");
      if (edit?.kind !== "set-job-create-analysis-kind") return;
      expect(edit.candidate).toBe(candidate);
      expect(edit.analysisKindRef).toBe(ANALYSIS_KIND_REF);
      expect(input.jobCreate).toBe(candidate);
      expectImmutablePlan(transition);
    }
  );

  it.each([
    "signing",
    "awaiting-confirmation",
    "unconfirmed"
  ] as const)("makes blocked %s AnalysisKind changes no-ops", (tag) => {
    const transition = planAnalysisKindChange({
      jobCreate: workflow(tag),
      analysisKindRef: null
    });

    expect(transition).toBe(NO_WORKSPACE_CONTEXT_TRANSITION);
  });

  it("gives selected-Job target change precedence and retains its candidate", () => {
    const candidate = selectedJob("target");
    const input = Object.freeze({
      targetChanged: true,
      enteredConflict: true,
      detailReadInvalidated: true,
      detailCandidate: candidate
    });
    const transition = planSelectedJobChange(input);

    expectExactOwners(transition.requestOwners, [
      "job-read",
      "job-provider-selection-read",
      "job-provider-selection-update",
      "job-description-update",
      "execution-attempt-list",
      "result-list",
      "result-read"
    ]);
    expect(transition.consequences).toEqual([
      { kind: "reset-job-provider-selection", reason: "job-change" },
      { kind: "clear-resolved-job-description-update" },
      { kind: "clear-job-cancellation-feedback-outside-current-scope" },
      { kind: "reset-analysis-results" },
      { kind: "reset-execution-attempts" },
      { kind: "clear-job-deletion-feedback-outside-current-scope" }
    ]);
    expect(transition.followUps).toHaveLength(2);
    const detail = transition.followUps[0];
    expect(detail?.kind).toBe("read-selected-job-detail");
    if (detail?.kind !== "read-selected-job-detail") return;
    expect(detail.candidate).toBe(candidate);
    expect(transition.followUps[1]).toEqual({
      kind: "refresh-selected-job-results"
    });
    expect(input.detailCandidate).toBe(candidate);
    expectImmutablePlan(transition);
  });

  it("keeps a target change complete when no detail candidate exists", () => {
    const transition = planSelectedJobChange(Object.freeze({
      targetChanged: true,
      enteredConflict: false,
      detailReadInvalidated: false,
      detailCandidate: null
    }));

    expect(transition.followUps).toEqual([
      { kind: "refresh-selected-job-results" }
    ]);
  });

  it("gives identity conflict precedence over detail invalidation", () => {
    const transition = planSelectedJobChange(Object.freeze({
      targetChanged: false,
      enteredConflict: true,
      detailReadInvalidated: true,
      detailCandidate: selectedJob("conflict")
    }));

    expectExactOwners(transition.requestOwners, [
      "execution-attempt-list",
      "result-list",
      "result-read"
    ]);
    expect(transition.consequences).toEqual([
      { kind: "reset-execution-attempts" },
      { kind: "reset-analysis-results" }
    ]);
    expect(transition.followUps).toEqual([]);
  });

  it("plans only Job detail invalidation and retains the reread candidate", () => {
    const candidate = selectedJob("detail");
    const input = Object.freeze({
      targetChanged: false,
      enteredConflict: false,
      detailReadInvalidated: true,
      detailCandidate: candidate
    });
    const transition = planSelectedJobChange(input);

    expectExactOwners(transition.requestOwners, ["job-read"]);
    expect(transition.consequences).toEqual([]);
    expect(transition.followUps).toHaveLength(1);
    const detail = transition.followUps[0];
    expect(detail?.kind).toBe("read-selected-job-detail");
    if (detail?.kind !== "read-selected-job-detail") return;
    expect(detail.candidate).toBe(candidate);
    expect(input.detailCandidate).toBe(candidate);
  });

  it("still invalidates a stale detail read when no reread candidate exists", () => {
    const transition = planSelectedJobChange(Object.freeze({
      targetChanged: false,
      enteredConflict: false,
      detailReadInvalidated: true,
      detailCandidate: null
    }));

    expectExactOwners(transition.requestOwners, ["job-read"]);
    expect(transition.consequences).toEqual([]);
    expect(transition.followUps).toEqual([]);
  });

  it("makes snapshot-only selected-Job changes no-ops", () => {
    const input = Object.freeze({
      targetChanged: false,
      enteredConflict: false,
      detailReadInvalidated: false,
      detailCandidate: selectedJob("unchanged")
    });

    const transition = planSelectedJobChange(input);

    expect(transition).toBe(NO_WORKSPACE_CONTEXT_TRANSITION);
    expect(input.detailCandidate).toBeDefined();
  });

  it("derives request owners from the transition matrix", () => {
    const transition = planProjectChange({
      selectionChanged: true,
      projectSelected: true,
      jobCreate: workflow("editing")
    });

    expect(
      transition.requestOwners
    ).toEqual(requestOwnersForTransition("project-change", {
      jobCreateCanChangeScope: true
    }));
  });

  it("derives feature order from the consequence matrix", () => {
    const transition = planProjectChange({
      selectionChanged: true,
      projectSelected: true,
      jobCreate: workflow("editing")
    });

    const expected = featureRefsForTransition("project-change", {
      jobCreateCanChangeScope: true
    });
    const actual = deduplicateConsequenceFeatures(transition.consequences);

    expect(actual).toEqual(expected);
  });

  it("checks all concrete transitions are typed literals", () => {
    const transitions: readonly WorkspaceContextTransition[] = [
      "analysis-kind-change",
      "credential-change",
      "job-change",
      "job-identity-conflict",
      "origin-change",
      "project-change"
    ];
    expect(transitions.includes("analysis-kind-change")).toBe(true);
    for (const transition of transitions) {
      expect(transition).toEqual(expect.any(String));
    }
  });

  it("deeply freezes the request and feature topology", () => {
    expect(Object.isFrozen(REQUEST_TRANSITION_MATRIX)).toBe(true);
    expect(Object.isFrozen(REQUEST_TRANSITION_MATRIX["project-change"])).toBe(true);
    expect(Object.isFrozen(REQUEST_TRANSITION_MATRIX["project-change"]["job-list"])).toBe(true);
    expect(Object.isFrozen(FEATURE_EFFECT_MATRIX)).toBe(true);
    expect(Object.isFrozen(FEATURE_EFFECT_MATRIX["project-change"])).toBe(true);
    expect(Object.isFrozen(FEATURE_EFFECT_MATRIX["project-change"]["job-directory"])).toBe(true);

    const requestEffect = REQUEST_TRANSITION_MATRIX["project-change"]["job-list"] as unknown as { order: number };
    const featureEffect = FEATURE_EFFECT_MATRIX["project-change"]["job-directory"] as unknown as { order: number };
    expect(() => { requestEffect.order = 99; }).toThrow();
    expect(() => { featureEffect.order = 99; }).toThrow();

    expect(requestOwnersForTransition("project-change", {
      jobCreateCanChangeScope: false
    })[0]).toBe("job-list");
    expect(featureRefsForTransition("project-change", {
      jobCreateCanChangeScope: false
    })[0]).toBe("job-directory");
  });
});

function deduplicateConsequenceFeatures(
  consequences: readonly WorkspaceContextConsequence[]
): readonly string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const consequence of consequences) {
    const feature = workspaceContextConsequenceFeature(consequence);
    if (seen.has(feature)) continue;
    seen.add(feature);
    ordered.push(feature);
  }
  return ordered;
}
