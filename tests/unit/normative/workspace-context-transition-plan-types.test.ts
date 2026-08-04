import { describe, expect, it } from "vitest";

import {
  NO_WORKSPACE_CONTEXT_TRANSITION,
  planCredentialChange,
  type WorkspaceContextActivePlan,
  type WorkspaceContextNoopPlan,
  type WorkspaceContextTransitionPlan
} from "../../../src/features/workspace/workspace-context-transition";

describe("workspace context transition plan types", () => {
  it("keeps the singleton in the statically empty branch", () => {
    const plan: WorkspaceContextNoopPlan = NO_WORKSPACE_CONTEXT_TRANSITION;
    expect(plan.transition).toBeNull();
    expect(plan.requestOwners).toEqual([]);
    expect(plan.consequences).toEqual([]);
    expect(plan.followUps).toEqual([]);
  });

  it("keeps an admitted planner result in the active branch", () => {
    const plan: WorkspaceContextActivePlan = planCredentialChange(false);
    expect(plan.transition).toBe("credential-change");
  });

  it("rejects effects in the statically empty branch", () => {
    const forgedNoop = {
      transition: null,
      requestOwners: [],
      consequences: [{ kind: "reset-analysis-results" }],
      followUps: []
    } as const;
    // @ts-expect-error A no-op plan cannot carry a semantic consequence.
    const plan: WorkspaceContextTransitionPlan = {
      ...forgedNoop
    };
    expect(plan).toBeDefined();
  });

  it("rejects an owner or follow-up in the statically empty branch", () => {
    const forgedOwnerNoop = {
      transition: null,
      requestOwners: ["job-read"],
      consequences: [],
      followUps: []
    } as const;
    // @ts-expect-error A no-op plan cannot carry a request owner.
    const ownerPlan: WorkspaceContextTransitionPlan = forgedOwnerNoop;

    const forgedFollowUpNoop = {
      transition: null,
      requestOwners: [],
      consequences: [],
      followUps: [{ kind: "refresh-jobs" }]
    } as const;
    // @ts-expect-error A no-op plan cannot carry a follow-up.
    const followUpPlan: WorkspaceContextTransitionPlan = forgedFollowUpNoop;

    expect(ownerPlan).toBeDefined();
    expect(followUpPlan).toBeDefined();
  });

  it("narrows the union from the transition discriminant", () => {
    const plan: WorkspaceContextTransitionPlan = Math.random() > 0.5
      ? NO_WORKSPACE_CONTEXT_TRANSITION
      : planCredentialChange(false);
    if (plan.transition === null) {
      expect(plan.consequences).toEqual([]);
    } else {
      expect(plan.transition).toBeTypeOf("string");
    }
  });
});
