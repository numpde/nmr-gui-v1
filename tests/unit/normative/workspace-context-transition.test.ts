import { describe, expect, it } from "vitest";

import type { AnalysisKindRef } from "../../../src/api/analysis-kind-ref";
import type { JobCreateWorkflow } from "../../../src/features/workspace/job-create-workflow";
import { SIGNED_REQUEST_OWNERS } from "../../../src/features/workspace/request-lifetime";
import type { SelectedJob } from "../../../src/features/workspace/selected-job-state";
import {
  planAnalysisKindChange,
  planAnalysisProviderContextChange,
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
        analysisKindSelection: { ref: null },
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
}

function expectedWorkspaceReset(reason: "credential-change" | "origin-change") {
  return [
    { kind: "reset-authentication-verification" },
    { kind: "reset-project-directory" },
    { kind: "reset-project-usage" },
    { kind: "reset-upload-directory" },
    { kind: "reset-selected-upload" },
    { kind: "interrupt-upload-download" },
    { kind: "reset-upload-description" },
    { kind: "reset-job-upload-set" },
    { kind: "interrupt-upload-transfer" },
    { kind: "interrupt-upload-deletion" },
    { kind: "reset-analysis-kind-discovery" },
    { kind: "reset-analysis-provider-discovery" },
    { kind: "reset-job-directory" },
    { kind: "reset-job-provider-selection", reason },
    { kind: "reset-job-description-update", reason },
    { kind: "reset-job-state-update", reason },
    { kind: "reset-analysis-results" },
    { kind: "reset-execution-attempts" },
    { kind: "reset-job-cancellation" },
    { kind: "reset-job-deletion", reason },
    { kind: "reset-job-create", reason, discardUserDraft: false }
  ];
}

function expectNoContextEffects(plan: WorkspaceContextTransitionPlan): void {
  expect(plan).toEqual({
    requestOwners: [],
    consequences: [],
    followUps: []
  });
}

describe("workspace context transition planning", () => {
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
    }
  );

  it("can discard the outgoing Job draft during a credential change", () => {
    const transition = planCredentialChange(true, true);

    expect(transition.consequences).toContainEqual({
      kind: "reset-job-create",
      reason: "credential-change",
      discardUserDraft: true
    });
  });

  it("plans origin change without the credential-install consequence", () => {
    const transition = planApiOriginChange();

    expectExactOwners(transition.requestOwners, SIGNED_REQUEST_OWNERS);
    expect(transition.consequences).toEqual(
      expectedWorkspaceReset("origin-change")
    );
    expect(transition.followUps).toEqual([]);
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
      "job-state-update",
      "analysis-kind-list",
      "analysis-provider-list",
      "job-create",
      "execution-attempt-list",
      "result-list",
      "result-read",
      "upload-list",
      "upload-transfer",
      "job-upload-set-read",
      "job-upload-set-replace",
      "upload-deletion",
      "upload-read",
      "upload-description",
      "upload-download",
      "project-usage"
    ]);
    expect(transition.consequences).toEqual([
      { kind: "reset-job-directory" },
      { kind: "reset-job-provider-selection", reason: "project-change" },
      { kind: "clear-resolved-job-description-update" },
      { kind: "reset-job-state-update", reason: "project-change" },
      { kind: "reset-analysis-results" },
      { kind: "reset-execution-attempts" },
      { kind: "clear-job-cancellation-feedback-outside-current-scope" },
      { kind: "reset-project-usage" },
    { kind: "reset-upload-directory" },
    { kind: "reset-selected-upload" },
    { kind: "interrupt-upload-download" },
    { kind: "reset-upload-description" },
    { kind: "reset-job-upload-set" },
    { kind: "interrupt-upload-transfer" },
    { kind: "interrupt-upload-deletion" },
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
      { kind: "refresh-uploads" },
      { kind: "refresh-jobs" }
    ]);
    const scopeEdit = transition.consequences.at(-1);
    expect(scopeEdit?.kind).toBe("set-job-create-analysis-kind");
    if (scopeEdit?.kind !== "set-job-create-analysis-kind") return;
    expect(scopeEdit.candidate).toBe(candidate);
  });

  it("makes unchanged Project selection a no-op", () => {
    const transition = planProjectChange({
      selectionChanged: false,
      projectSelected: true,
      jobCreate: workflow("editing")
    });

    expectNoContextEffects(transition);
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
      expect(transition.followUps).toEqual([
        { kind: "refresh-selected-analysis-providers" }
      ]);
    }
  );

  it("changes Provider context without rewriting an already-published draft", () => {
    const transition = planAnalysisProviderContextChange(ANALYSIS_KIND_REF);

    expectExactOwners(transition.requestOwners, ["analysis-provider-list"]);
    expect(transition.consequences).toEqual([
      { kind: "reset-analysis-provider-discovery" }
    ]);
    expect(transition.followUps).toEqual([
      { kind: "refresh-selected-analysis-providers" }
    ]);
  });

  it.each([
    "signing",
    "awaiting-confirmation",
    "unconfirmed"
  ] as const)("makes blocked %s AnalysisKind changes no-ops", (tag) => {
    const transition = planAnalysisKindChange({
      jobCreate: workflow(tag),
      analysisKindRef: null
    });

    expectNoContextEffects(transition);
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
      "job-state-update",
      "execution-attempt-list",
      "result-list",
      "result-read",
      "job-upload-set-read",
      "job-upload-set-replace"
    ]);
    expect(transition.consequences).toEqual([
      { kind: "reset-job-provider-selection", reason: "job-change" },
      { kind: "reset-job-upload-set" },
      { kind: "clear-resolved-job-description-update" },
      { kind: "reset-job-state-update", reason: "job-change" },
      { kind: "clear-job-cancellation-feedback-outside-current-scope" },
      { kind: "reset-analysis-results" },
      { kind: "reset-execution-attempts" },
      { kind: "clear-job-deletion-feedback-outside-current-scope" }
    ]);
    expect(transition.followUps).toEqual([{
      kind: "load-selected-job",
      candidate
    }]);
  });

  it("keeps a target change complete when no detail candidate exists", () => {
    const transition = planSelectedJobChange(Object.freeze({
      targetChanged: true,
      enteredConflict: false,
      detailReadInvalidated: false,
      detailCandidate: null
    }));

    expect(transition.followUps).toEqual([
      { kind: "load-selected-job", candidate: null }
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
      "job-state-update",
      "execution-attempt-list",
      "result-list",
      "result-read",
      "job-upload-set-read",
      "job-upload-set-replace"
    ]);
    expect(transition.consequences).toEqual([
      { kind: "reset-job-upload-set" },
      { kind: "reset-job-state-update", reason: "job-change" },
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
    expect(detail?.kind).toBe("load-selected-job");
    if (detail?.kind !== "load-selected-job") return;
    expect(detail.candidate).toBe(candidate);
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

    expectNoContextEffects(transition);
  });

});
