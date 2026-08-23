import { jobCreateCanChangeScope, type JobCreateScopeEditCandidate, type JobCreateWorkflow } from "./job-create-workflow";
import { SIGNED_REQUEST_OWNERS, type SignedRequestOwner } from "./request-lifetime";
import type { SelectedJob } from "./selected-job-state";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";

export type WorkspaceContextTransition =
  | "analysis-kind-change"
  | "credential-change"
  | "job-change"
  | "job-identity-conflict"
  | "origin-change"
  | "project-change";

type TransitionEffect =
  | Readonly<{ kind: "preserve"; }>
  | Readonly<{ kind: "affected"; order: number; }>
  | Readonly<{ kind: "affected-on-selected-job-target-change"; order: number; }>
  | Readonly<{ kind: "affected-when-job-create-can-change-scope"; order: number; }>;

export type WorkspaceContextConsequence =
  | Readonly<{ kind: "reset-authentication-verification" }>
  | Readonly<{ kind: "reset-project-directory" }>
  | Readonly<{ kind: "reset-analysis-kind-discovery" }>
  | Readonly<{ kind: "reset-analysis-provider-discovery" }>
  | Readonly<{ kind: "reset-job-directory" }>
  | Readonly<{ kind: "reset-job-provider-selection"; reason: "credential-change" | "origin-change" | "project-change" | "job-change"; }>
  | Readonly<{ kind: "reset-job-description-update"; reason: "credential-change" | "origin-change"; }>
  | Readonly<{ kind: "clear-resolved-job-description-update" }>
  | Readonly<{ kind: "reset-job-state-update"; reason: "credential-change" | "origin-change" | "project-change" | "job-change" }>
  | Readonly<{ kind: "reset-analysis-results" }>
  | Readonly<{ kind: "reset-execution-attempts" }>
  | Readonly<{ kind: "reset-job-cancellation" }>
  | Readonly<{ kind: "clear-job-cancellation-feedback-outside-current-scope" }>
  | Readonly<{
      kind: "reset-job-deletion";
      reason: "credential-change" | "origin-change";
    }>
  | Readonly<{ kind: "clear-job-deletion-feedback-outside-current-scope" }>
  | Readonly<{
      kind: "reset-job-create";
      reason: "credential-change" | "origin-change";
      discardUserDraft: boolean;
    }>
  | Readonly<{ kind: "ensure-job-create-identity-if-editing" }>
  | Readonly<{ kind: "set-job-create-analysis-kind"; candidate: JobCreateScopeEditCandidate; analysisKindRef: AnalysisKindRef | null; }>;

export type WorkspaceContextFollowUp =
  | Readonly<{ kind: "refresh-analysis-kinds" }>
  | Readonly<{ kind: "refresh-jobs" }>
  | Readonly<{ kind: "refresh-selected-analysis-providers" }>
  | Readonly<{ kind: "load-selected-job"; candidate: SelectedJob | null; }>;

export type WorkspaceContextNoopPlan = Readonly<{
  transition: null;
  requestOwners: readonly [];
  consequences: readonly [];
  followUps: readonly [];
}>;

export type WorkspaceContextActivePlan = Readonly<{
  transition: WorkspaceContextTransition;
  requestOwners: readonly SignedRequestOwner[];
  consequences: readonly WorkspaceContextConsequence[];
  followUps: readonly WorkspaceContextFollowUp[];
}>;

export type WorkspaceContextTransitionPlan =
  | WorkspaceContextNoopPlan
  | WorkspaceContextActivePlan;

const REQUEST_TRANSITION_MATRIX = {
  "credential-change": {
    "authentication-verification": { kind: "affected", order: 1 },
    "project-list": { kind: "affected", order: 2 },
    "analysis-kind-list": { kind: "affected", order: 3 },
    "analysis-provider-list": { kind: "affected", order: 4 },
    "job-list": { kind: "affected", order: 5 },
    "job-read": { kind: "affected", order: 6 },
    "job-provider-selection-read": { kind: "affected", order: 7 },
    "job-provider-selection-update": { kind: "affected", order: 8 },
    "job-create-read": { kind: "affected", order: 9 },
    "job-description-update": { kind: "affected", order: 10 },
    "job-state-update": { kind: "affected", order: 11 },
    "job-cancellation": { kind: "affected", order: 12 },
    "job-deletion": { kind: "affected", order: 13 },
    "job-create": { kind: "affected", order: 14 },
    "execution-attempt-list": { kind: "affected", order: 15 },
    "result-list": { kind: "affected", order: 16 },
    "result-read": { kind: "affected", order: 17 }
  },
  "origin-change": {
    "authentication-verification": { kind: "affected", order: 1 },
    "project-list": { kind: "affected", order: 2 },
    "analysis-kind-list": { kind: "affected", order: 3 },
    "analysis-provider-list": { kind: "affected", order: 4 },
    "job-list": { kind: "affected", order: 5 },
    "job-read": { kind: "affected", order: 6 },
    "job-provider-selection-read": { kind: "affected", order: 7 },
    "job-provider-selection-update": { kind: "affected", order: 8 },
    "job-create-read": { kind: "affected", order: 9 },
    "job-description-update": { kind: "affected", order: 10 },
    "job-state-update": { kind: "affected", order: 11 },
    "job-cancellation": { kind: "affected", order: 12 },
    "job-deletion": { kind: "affected", order: 13 },
    "job-create": { kind: "affected", order: 14 },
    "execution-attempt-list": { kind: "affected", order: 15 },
    "result-list": { kind: "affected", order: 16 },
    "result-read": { kind: "affected", order: 17 }
  },
  "project-change": {
    "authentication-verification": { kind: "preserve" },
    "project-list": { kind: "preserve" },
    "analysis-kind-list": { kind: "affected", order: 7 },
    "analysis-provider-list": { kind: "affected", order: 8 },
    "job-list": { kind: "affected", order: 1 },
    "job-read": { kind: "affected", order: 2 },
    "job-provider-selection-read": { kind: "affected", order: 3 },
    "job-provider-selection-update": { kind: "affected", order: 4 },
    "job-create-read": { kind: "preserve" },
    "job-description-update": { kind: "affected", order: 5 },
    "job-state-update": { kind: "affected", order: 6 },
    "job-cancellation": { kind: "preserve" },
    "job-deletion": { kind: "affected-on-selected-job-target-change", order: 9 },
    "job-create": { kind: "affected-when-job-create-can-change-scope", order: 10 },
    "execution-attempt-list": { kind: "affected", order: 11 },
    "result-list": { kind: "affected", order: 12 },
    "result-read": { kind: "affected", order: 13 }
  },
  "analysis-kind-change": {
    "authentication-verification": { kind: "preserve" },
    "project-list": { kind: "preserve" },
    "analysis-kind-list": { kind: "preserve" },
    "analysis-provider-list": { kind: "affected", order: 2 },
    "job-list": { kind: "preserve" },
    "job-read": { kind: "preserve" },
    "job-provider-selection-read": { kind: "preserve" },
    "job-provider-selection-update": { kind: "preserve" },
    "job-create-read": { kind: "preserve" },
    "job-description-update": { kind: "preserve" },
    "job-state-update": { kind: "preserve" },
    "job-cancellation": { kind: "preserve" },
    "job-deletion": { kind: "preserve" },
    "job-create": { kind: "affected", order: 1 },
    "execution-attempt-list": { kind: "preserve" },
    "result-list": { kind: "preserve" },
    "result-read": { kind: "preserve" }
  },
  "job-change": {
    "authentication-verification": { kind: "preserve" },
    "project-list": { kind: "preserve" },
    "analysis-kind-list": { kind: "preserve" },
    "analysis-provider-list": { kind: "preserve" },
    "job-list": { kind: "preserve" },
    "job-read": { kind: "affected", order: 1 },
    "job-provider-selection-read": { kind: "affected-on-selected-job-target-change", order: 2 },
    "job-provider-selection-update": { kind: "affected-on-selected-job-target-change", order: 3 },
    "job-create-read": { kind: "preserve" },
    "job-description-update": { kind: "affected-on-selected-job-target-change", order: 4 },
    "job-state-update": { kind: "affected-on-selected-job-target-change", order: 5 },
    "job-cancellation": { kind: "preserve" },
    "job-deletion": { kind: "preserve" },
    "job-create": { kind: "preserve" },
    "execution-attempt-list": { kind: "affected-on-selected-job-target-change", order: 6 },
    "result-list": { kind: "affected-on-selected-job-target-change", order: 7 },
    "result-read": { kind: "affected-on-selected-job-target-change", order: 8 }
  },
  "job-identity-conflict": {
    "authentication-verification": { kind: "preserve" },
    "project-list": { kind: "preserve" },
    "analysis-kind-list": { kind: "preserve" },
    "analysis-provider-list": { kind: "preserve" },
    "job-list": { kind: "preserve" },
    "job-read": { kind: "preserve" },
    "job-provider-selection-read": { kind: "preserve" },
    "job-provider-selection-update": { kind: "preserve" },
    "job-create-read": { kind: "preserve" },
    "job-description-update": { kind: "preserve" },
    "job-state-update": { kind: "affected", order: 1 },
    "job-cancellation": { kind: "preserve" },
    "job-deletion": { kind: "preserve" },
    "job-create": { kind: "preserve" },
    "execution-attempt-list": { kind: "affected", order: 2 },
    "result-list": { kind: "affected", order: 3 },
    "result-read": { kind: "affected", order: 4 }
  }
} as const satisfies Readonly<Record<WorkspaceContextTransition, Readonly<Record<SignedRequestOwner, TransitionEffect>>> >;

const NO_FOLLOW_UPS = [] as const;

export const NO_WORKSPACE_CONTEXT_TRANSITION = {
  transition: null,
  requestOwners: [],
  consequences: [],
  followUps: NO_FOLLOW_UPS
} as const satisfies WorkspaceContextNoopPlan;

type TransitionEffectContext = Readonly<{
  selectedJobTargetChanged: boolean;
  jobCreateCanChangeScope: boolean;
}>;

function transitionContext(
  transition: WorkspaceContextTransition,
  input: Readonly<{
    selectedJobTargetChanged?: boolean;
    jobCreateCanChangeScope?: boolean;
  }>
): TransitionEffectContext {
  return {
    selectedJobTargetChanged: transition === "job-change" && Boolean(input.selectedJobTargetChanged),
    jobCreateCanChangeScope: Boolean(input.jobCreateCanChangeScope)
  };
}

function isAffected(effect: TransitionEffect, context: TransitionEffectContext): boolean {
  if (effect.kind === "preserve") return false;
  if (effect.kind === "affected") return true;
  if (effect.kind === "affected-on-selected-job-target-change") {
    return context.selectedJobTargetChanged;
  }
  return context.jobCreateCanChangeScope;
}

function requestOwnersForTransition(
  transition: WorkspaceContextTransition,
  context: TransitionEffectContext
): readonly SignedRequestOwner[] {
  const row = REQUEST_TRANSITION_MATRIX[transition];
  const affected = SIGNED_REQUEST_OWNERS
    .map((key) => ({ key, effect: row[key] }))
    .filter(({ effect }) => isAffected(effect, context))
    .map(({ key, effect }) => ({
      key,
      order: effect.kind === "preserve" ? 0 : effect.order
    }));

  const byOrder = [...affected].sort((left, right) => left.order - right.order);
  const seen = new Set<number>();
  const ordered: SignedRequestOwner[] = [];
  for (const item of byOrder) {
    if (seen.has(item.order)) {
      throw new Error("Request matrix order collision.");
    }
    seen.add(item.order);
    ordered.push(item.key);
  }
  return ordered;
}

function plan(
  transition: WorkspaceContextTransition,
  context: TransitionEffectContext,
  consequences: readonly WorkspaceContextConsequence[],
  followUps: readonly WorkspaceContextFollowUp[] = NO_FOLLOW_UPS
): WorkspaceContextActivePlan {
  const requestOwners = requestOwnersForTransition(transition, context);
  return {
    transition,
    requestOwners,
    consequences,
    followUps
  };
}

function planCandidate(workflow: JobCreateWorkflow): JobCreateScopeEditCandidate | null {
  return jobCreateCanChangeScope(workflow) ? workflow : null;
}

export function planCredentialChange(
  credentialInstalled: boolean,
  discardJobCreateDraft = false
): WorkspaceContextActivePlan {
  const transition: WorkspaceContextTransition = "credential-change";
  const context = transitionContext(transition, {});
  const consequences: WorkspaceContextConsequence[] = [
    { kind: "reset-authentication-verification" },
    { kind: "reset-project-directory" },
    { kind: "reset-analysis-kind-discovery" },
    { kind: "reset-analysis-provider-discovery" },
    { kind: "reset-job-directory" },
    { kind: "reset-job-provider-selection", reason: "credential-change" },
    { kind: "reset-job-description-update", reason: "credential-change" },
    { kind: "reset-job-state-update", reason: "credential-change" },
    { kind: "reset-analysis-results" },
    { kind: "reset-execution-attempts" },
    { kind: "reset-job-cancellation" },
    { kind: "reset-job-deletion", reason: "credential-change" },
    {
      kind: "reset-job-create",
      reason: "credential-change",
      discardUserDraft: discardJobCreateDraft
    }
  ];
  if (credentialInstalled) {
    consequences.push({ kind: "ensure-job-create-identity-if-editing" });
  }
  return plan(transition, context, consequences);
}

export function planApiOriginChange(): WorkspaceContextActivePlan {
  const transition: WorkspaceContextTransition = "origin-change";
  const context = transitionContext(transition, {});
  return plan(transition, context, [
    { kind: "reset-authentication-verification" },
    { kind: "reset-project-directory" },
    { kind: "reset-analysis-kind-discovery" },
    { kind: "reset-analysis-provider-discovery" },
    { kind: "reset-job-directory" },
    { kind: "reset-job-provider-selection", reason: "origin-change" },
    { kind: "reset-job-description-update", reason: "origin-change" },
    { kind: "reset-job-state-update", reason: "origin-change" },
    { kind: "reset-analysis-results" },
    { kind: "reset-execution-attempts" },
    { kind: "reset-job-cancellation" },
    { kind: "reset-job-deletion", reason: "origin-change" },
    {
      kind: "reset-job-create",
      reason: "origin-change",
      discardUserDraft: false
    }
  ]);
}

export function planProjectChange(input: Readonly<{
  selectionChanged: boolean;
  projectSelected: boolean;
  jobCreate: JobCreateWorkflow;
}>): WorkspaceContextTransitionPlan {
  if (!input.selectionChanged) return NO_WORKSPACE_CONTEXT_TRANSITION;
  const transition: WorkspaceContextTransition = "project-change";
  const candidate = planCandidate(input.jobCreate);
  const context = transitionContext(transition, {
    jobCreateCanChangeScope: candidate !== null
  });
  const followUps = input.projectSelected
    ? [
      { kind: "refresh-analysis-kinds" },
      { kind: "refresh-jobs" }
    ] as const
    : NO_FOLLOW_UPS;
  const consequences: WorkspaceContextConsequence[] = [
    { kind: "reset-job-directory" },
    { kind: "reset-job-provider-selection", reason: "project-change" },
    { kind: "clear-resolved-job-description-update" },
    { kind: "reset-job-state-update", reason: "project-change" },
    { kind: "reset-analysis-results" },
    { kind: "reset-execution-attempts" },
    { kind: "clear-job-cancellation-feedback-outside-current-scope" },
    { kind: "reset-analysis-kind-discovery" },
    { kind: "reset-analysis-provider-discovery" },
    { kind: "clear-job-deletion-feedback-outside-current-scope" }
  ];
  if (candidate !== null) {
    consequences.push({
      kind: "set-job-create-analysis-kind",
      candidate,
      analysisKindRef: null
    });
  }
  return plan(transition, context, consequences, followUps);
}

export function planAnalysisKindChange(input: Readonly<{
  jobCreate: JobCreateWorkflow;
  analysisKindRef: AnalysisKindRef | null;
}>): WorkspaceContextTransitionPlan {
  const candidate = planCandidate(input.jobCreate);
  if (candidate === null) return NO_WORKSPACE_CONTEXT_TRANSITION;
  const transition: WorkspaceContextTransition = "analysis-kind-change";
  const context = transitionContext(transition, { jobCreateCanChangeScope: true });
  const followUps = input.analysisKindRef === null
    ? NO_FOLLOW_UPS
    : [{ kind: "refresh-selected-analysis-providers" }] as const;
  return plan(transition, context, [
    { kind: "reset-analysis-provider-discovery" },
    {
      kind: "set-job-create-analysis-kind",
      candidate,
      analysisKindRef: input.analysisKindRef
    }
  ], followUps);
}

export function planSelectedJobChange(input: Readonly<{
  targetChanged: boolean;
  enteredConflict: boolean;
  detailReadInvalidated: boolean;
  detailCandidate: SelectedJob | null;
}>): WorkspaceContextTransitionPlan {
  if (input.targetChanged) {
    const transition: WorkspaceContextTransition = "job-change";
    const context = transitionContext(transition, {
      selectedJobTargetChanged: true
    });
    const followUps: WorkspaceContextFollowUp[] = [{
      kind: "load-selected-job",
      candidate: input.detailCandidate
    }];
    return plan(transition, context, [
      { kind: "reset-job-provider-selection", reason: "job-change" },
      { kind: "clear-resolved-job-description-update" },
      { kind: "reset-job-state-update", reason: "job-change" },
      { kind: "clear-job-cancellation-feedback-outside-current-scope" },
      { kind: "reset-analysis-results" },
      { kind: "reset-execution-attempts" },
      { kind: "clear-job-deletion-feedback-outside-current-scope" }
    ], followUps);
  }

  if (input.enteredConflict) {
    const transition: WorkspaceContextTransition = "job-identity-conflict";
    const context = transitionContext(transition, {});
    return plan(transition, context, [
      { kind: "reset-job-state-update", reason: "job-change" },
      { kind: "reset-execution-attempts" },
      { kind: "reset-analysis-results" }
    ]);
  }

  if (!input.detailReadInvalidated) {
    return NO_WORKSPACE_CONTEXT_TRANSITION;
  }

  const transition: WorkspaceContextTransition = "job-change";
  const context = transitionContext(transition, {
    selectedJobTargetChanged: false
  });

  return plan(transition, context, [],
    input.detailCandidate === null
      ? NO_FOLLOW_UPS
      : [{ kind: "load-selected-job", candidate: input.detailCandidate }]
  );
}
