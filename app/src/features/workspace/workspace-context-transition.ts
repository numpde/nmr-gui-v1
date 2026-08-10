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

export type TransitionEffect =
  | Readonly<{ kind: "preserve"; }>
  | Readonly<{ kind: "affected"; order: number; }>
  | Readonly<{ kind: "affected-on-selected-job-target-change"; order: number; }>
  | Readonly<{ kind: "affected-when-job-create-can-change-scope"; order: number; }>;

export const WORKSPACE_FEATURE_REFS = Object.freeze([
  "authentication-verification",
  "project-directory",
  "analysis-kind-discovery",
  "analysis-provider-discovery",
  "job-directory",
  "job-provider-selection",
  "job-description-update",
  "analysis-results",
  "execution-attempts",
  "job-cancellation",
  "job-deletion",
  "job-create"
] as const);

export type WorkspaceFeatureRef = (typeof WORKSPACE_FEATURE_REFS)[number];

export type WorkspaceContextConsequence =
  | Readonly<{ kind: "reset-authentication-verification" }>
  | Readonly<{ kind: "reset-project-directory" }>
  | Readonly<{ kind: "reset-analysis-kind-discovery" }>
  | Readonly<{ kind: "reset-analysis-provider-discovery" }>
  | Readonly<{ kind: "reset-job-directory" }>
  | Readonly<{ kind: "reset-job-provider-selection"; reason: "credential-change" | "origin-change" | "project-change" | "job-change"; }>
  | Readonly<{ kind: "reset-job-description-update"; reason: "credential-change" | "origin-change"; }>
  | Readonly<{ kind: "clear-resolved-job-description-update" }>
  | Readonly<{ kind: "reset-analysis-results" }>
  | Readonly<{ kind: "reset-execution-attempts" }>
  | Readonly<{ kind: "reset-job-cancellation" }>
  | Readonly<{ kind: "clear-job-cancellation-feedback-outside-current-scope" }>
  | Readonly<{
      kind: "reset-job-deletion";
      reason: "credential-change" | "origin-change";
    }>
  | Readonly<{ kind: "clear-job-deletion-feedback-outside-current-scope" }>
  | Readonly<{ kind: "reset-job-create"; reason: "credential-change" | "origin-change"; }>
  | Readonly<{ kind: "ensure-job-create-identity-if-editing" }>
  | Readonly<{ kind: "set-job-create-analysis-kind"; candidate: JobCreateScopeEditCandidate; analysisKindRef: AnalysisKindRef | null; }>;

export type WorkspaceContextFollowUp =
  | Readonly<{ kind: "refresh-analysis-kinds" }>
  | Readonly<{ kind: "refresh-jobs" }>
  | Readonly<{ kind: "read-selected-job-detail"; candidate: SelectedJob; }>
  | Readonly<{ kind: "refresh-selected-job-results" }>;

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

function freezeTransitionMatrix<
  Transition extends string,
  Owner extends string
>(
  matrix: Readonly<Record<Transition, Readonly<Record<Owner, TransitionEffect>>>>
): Readonly<Record<Transition, Readonly<Record<Owner, TransitionEffect>>>> {
  const rows = Object.fromEntries(
    Object.entries(matrix).map(([transition, row]) => [
      transition,
      Object.freeze(
        Object.fromEntries(
          Object.entries(row as Readonly<Record<string, TransitionEffect>>).map(([owner, effect]) => [
            owner,
            Object.freeze({ ...effect })
          ])
        )
      )
    ])
  );
  return Object.freeze(rows) as Readonly<Record<Transition, Readonly<Record<Owner, TransitionEffect>>>>;
}

export const REQUEST_TRANSITION_MATRIX = freezeTransitionMatrix({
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
    "job-cancellation": { kind: "affected", order: 11 },
    "job-deletion": { kind: "affected", order: 12 },
    "job-create": { kind: "affected", order: 13 },
    "execution-attempt-list": { kind: "affected", order: 14 },
    "result-list": { kind: "affected", order: 15 },
    "result-read": { kind: "affected", order: 16 }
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
    "job-cancellation": { kind: "affected", order: 11 },
    "job-deletion": { kind: "affected", order: 12 },
    "job-create": { kind: "affected", order: 13 },
    "execution-attempt-list": { kind: "affected", order: 14 },
    "result-list": { kind: "affected", order: 15 },
    "result-read": { kind: "affected", order: 16 }
  },
  "project-change": {
    "authentication-verification": { kind: "preserve" },
    "project-list": { kind: "preserve" },
    "analysis-kind-list": { kind: "affected", order: 6 },
    "analysis-provider-list": { kind: "affected", order: 7 },
    "job-list": { kind: "affected", order: 1 },
    "job-read": { kind: "affected", order: 2 },
    "job-provider-selection-read": { kind: "affected", order: 3 },
    "job-provider-selection-update": { kind: "affected", order: 4 },
    "job-create-read": { kind: "preserve" },
    "job-description-update": { kind: "affected", order: 5 },
    "job-cancellation": { kind: "preserve" },
    "job-deletion": { kind: "affected-on-selected-job-target-change", order: 8 },
    "job-create": { kind: "affected-when-job-create-can-change-scope", order: 9 },
    "execution-attempt-list": { kind: "affected", order: 10 },
    "result-list": { kind: "affected", order: 11 },
    "result-read": { kind: "affected", order: 12 }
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
    "job-cancellation": { kind: "preserve" },
    "job-deletion": { kind: "preserve" },
    "job-create": { kind: "preserve" },
    "execution-attempt-list": { kind: "affected-on-selected-job-target-change", order: 5 },
    "result-list": { kind: "affected-on-selected-job-target-change", order: 6 },
    "result-read": { kind: "affected-on-selected-job-target-change", order: 7 }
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
    "job-cancellation": { kind: "preserve" },
    "job-deletion": { kind: "preserve" },
    "job-create": { kind: "preserve" },
    "execution-attempt-list": { kind: "affected", order: 1 },
    "result-list": { kind: "affected", order: 2 },
    "result-read": { kind: "affected", order: 3 }
  }
} satisfies Readonly<Record<WorkspaceContextTransition, Readonly<Record<SignedRequestOwner, TransitionEffect>>> >);

export const FEATURE_EFFECT_MATRIX = freezeTransitionMatrix({
  "credential-change": {
    "authentication-verification": { kind: "affected", order: 1 },
    "project-directory": { kind: "affected", order: 2 },
    "analysis-kind-discovery": { kind: "affected", order: 3 },
    "analysis-provider-discovery": { kind: "affected", order: 4 },
    "job-directory": { kind: "affected", order: 5 },
    "job-provider-selection": { kind: "affected", order: 6 },
    "job-description-update": { kind: "affected", order: 7 },
    "analysis-results": { kind: "affected", order: 8 },
    "execution-attempts": { kind: "affected", order: 9 },
    "job-cancellation": { kind: "affected", order: 10 },
    "job-deletion": { kind: "affected", order: 11 },
    "job-create": { kind: "affected", order: 12 }
  },
  "origin-change": {
    "authentication-verification": { kind: "affected", order: 1 },
    "project-directory": { kind: "affected", order: 2 },
    "analysis-kind-discovery": { kind: "affected", order: 3 },
    "analysis-provider-discovery": { kind: "affected", order: 4 },
    "job-directory": { kind: "affected", order: 5 },
    "job-provider-selection": { kind: "affected", order: 6 },
    "job-description-update": { kind: "affected", order: 7 },
    "analysis-results": { kind: "affected", order: 8 },
    "execution-attempts": { kind: "affected", order: 9 },
    "job-cancellation": { kind: "affected", order: 10 },
    "job-deletion": { kind: "affected", order: 11 },
    "job-create": { kind: "affected", order: 12 }
  },
  "project-change": {
    "authentication-verification": { kind: "preserve" },
    "project-directory": { kind: "preserve" },
    "analysis-kind-discovery": { kind: "affected", order: 7 },
    "analysis-provider-discovery": { kind: "affected", order: 8 },
    "job-directory": { kind: "affected", order: 1 },
    "job-provider-selection": { kind: "affected", order: 2 },
    "job-description-update": { kind: "affected", order: 3 },
    "analysis-results": { kind: "affected", order: 4 },
    "execution-attempts": { kind: "affected", order: 5 },
    "job-cancellation": { kind: "affected", order: 6 },
    "job-deletion": { kind: "affected", order: 9 },
    "job-create": { kind: "affected-when-job-create-can-change-scope", order: 10 }
  },
  "analysis-kind-change": {
    "authentication-verification": { kind: "preserve" },
    "project-directory": { kind: "preserve" },
    "analysis-kind-discovery": { kind: "preserve" },
    "analysis-provider-discovery": { kind: "affected", order: 1 },
    "job-directory": { kind: "preserve" },
    "job-provider-selection": { kind: "preserve" },
    "job-description-update": { kind: "preserve" },
    "analysis-results": { kind: "preserve" },
    "execution-attempts": { kind: "preserve" },
    "job-cancellation": { kind: "preserve" },
    "job-deletion": { kind: "preserve" },
    "job-create": { kind: "affected", order: 2 }
  },
  "job-change": {
    "authentication-verification": { kind: "preserve" },
    "project-directory": { kind: "preserve" },
    "analysis-kind-discovery": { kind: "preserve" },
    "analysis-provider-discovery": { kind: "preserve" },
    "job-directory": { kind: "preserve" },
    "job-provider-selection": { kind: "affected-on-selected-job-target-change", order: 1 },
    "job-description-update": { kind: "affected-on-selected-job-target-change", order: 2 },
    "job-cancellation": { kind: "affected-on-selected-job-target-change", order: 3 },
    "analysis-results": { kind: "affected-on-selected-job-target-change", order: 4 },
    "execution-attempts": { kind: "affected-on-selected-job-target-change", order: 5 },
    "job-deletion": { kind: "affected-on-selected-job-target-change", order: 6 },
    "job-create": { kind: "preserve" }
  },
  "job-identity-conflict": {
    "authentication-verification": { kind: "preserve" },
    "project-directory": { kind: "preserve" },
    "analysis-kind-discovery": { kind: "preserve" },
    "analysis-provider-discovery": { kind: "preserve" },
    "job-directory": { kind: "preserve" },
    "job-provider-selection": { kind: "preserve" },
    "job-description-update": { kind: "preserve" },
    "analysis-results": { kind: "affected", order: 2 },
    "execution-attempts": { kind: "affected", order: 1 },
    "job-cancellation": { kind: "preserve" },
    "job-deletion": { kind: "preserve" },
    "job-create": { kind: "preserve" }
  }
} satisfies Readonly<Record<WorkspaceContextTransition, Readonly<Record<WorkspaceFeatureRef, TransitionEffect>>> >);

const NO_CONSEQUENCES: readonly [] = Object.freeze([]);
const NO_FOLLOW_UPS: readonly [] = Object.freeze([]);
const NO_REQUEST_OWNERS: readonly [] = Object.freeze([]);

export const NO_WORKSPACE_CONTEXT_TRANSITION = Object.freeze({
  transition: null,
  requestOwners: NO_REQUEST_OWNERS,
  consequences: NO_CONSEQUENCES,
  followUps: NO_FOLLOW_UPS
}) satisfies WorkspaceContextNoopPlan;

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

function orderedKeysFromMatrixRow<RowItem extends string>(
  row: Readonly<Record<RowItem, TransitionEffect>>,
  context: TransitionEffectContext,
  keys: readonly RowItem[],
  topologyName: "Request" | "Feature"
): readonly RowItem[] {
  const affected = keys
    .map((key) => ({ key, effect: row[key] }))
    .filter(({ effect }) => isAffected(effect, context))
    .map(({ key, effect }) => ({
      key,
      order: effect.kind === "preserve" ? 0 : effect.order
    }));

  const byOrder = [...affected].sort((left, right) => left.order - right.order);
  const seen = new Set<number>();
  const ordered: RowItem[] = [];
  for (const item of byOrder) {
    if (seen.has(item.order)) {
      throw new Error(`${topologyName} matrix order collision.`);
    }
    seen.add(item.order);
    ordered.push(item.key);
  }
  return Object.freeze(ordered);
}

export function requestOwnersForTransition(
  transition: WorkspaceContextTransition,
  context: Readonly<{ selectedJobTargetChanged?: boolean; jobCreateCanChangeScope?: boolean; }>
): readonly SignedRequestOwner[] {
  return Object.freeze(
    orderedKeysFromMatrixRow(
      REQUEST_TRANSITION_MATRIX[transition],
      transitionContext(transition, context),
      SIGNED_REQUEST_OWNERS,
      "Request"
    )
  );
}

export function featureRefsForTransition(
  transition: WorkspaceContextTransition,
  context: Readonly<{ selectedJobTargetChanged?: boolean; jobCreateCanChangeScope?: boolean; }>
): readonly WorkspaceFeatureRef[] {
  return Object.freeze(
    orderedKeysFromMatrixRow(
      FEATURE_EFFECT_MATRIX[transition],
      transitionContext(transition, context),
      WORKSPACE_FEATURE_REFS,
      "Feature"
    )
  );
}

function deduplicateConsequenceFeatures(
  consequences: readonly WorkspaceContextConsequence[]
): readonly WorkspaceFeatureRef[] {
  const seen = new Set<WorkspaceFeatureRef>();
  const ordered: WorkspaceFeatureRef[] = [];
  for (const consequence of consequences) {
    const feature = workspaceContextConsequenceFeature(consequence);
    if (seen.has(feature)) continue;
    seen.add(feature);
    ordered.push(feature);
  }
  return Object.freeze(ordered);
}

function expectConsequenceSetCoversFeatureTopology(
  transition: WorkspaceContextTransition,
  context: TransitionEffectContext,
  consequences: readonly WorkspaceContextConsequence[]
): void {
  const expected = featureRefsForTransition(transition, context);
  const actual = deduplicateConsequenceFeatures(consequences);
  if (expected.length !== actual.length) {
    throw new Error("Transition consequence features do not match matrix topology.");
  }
  for (let index = 0; index < expected.length; index += 1) {
    if (expected[index] !== actual[index]) {
      throw new Error("Transition consequence features do not match matrix topology.");
    }
  }
  if (transition === "job-change" && !context.selectedJobTargetChanged) {
    if (consequences.length !== 0) {
      throw new Error("Job detail invalidation should not carry semantic consequences.");
    }
  }
}

export function workspaceContextConsequenceFeature(
  consequence: WorkspaceContextConsequence
): WorkspaceFeatureRef {
  if (consequence.kind === "reset-authentication-verification") return "authentication-verification";
  if (consequence.kind === "reset-project-directory") return "project-directory";
  if (consequence.kind === "reset-analysis-kind-discovery") return "analysis-kind-discovery";
  if (consequence.kind === "reset-analysis-provider-discovery") return "analysis-provider-discovery";
  if (consequence.kind === "reset-job-directory") return "job-directory";
  if (consequence.kind === "reset-job-provider-selection") return "job-provider-selection";
  if (consequence.kind === "reset-job-description-update" || consequence.kind === "clear-resolved-job-description-update") {
    return "job-description-update";
  }
  if (consequence.kind === "reset-analysis-results") return "analysis-results";
  if (consequence.kind === "reset-execution-attempts") return "execution-attempts";
  if (consequence.kind === "reset-job-cancellation" || consequence.kind === "clear-job-cancellation-feedback-outside-current-scope") return "job-cancellation";
  if (consequence.kind === "reset-job-deletion" || consequence.kind === "clear-job-deletion-feedback-outside-current-scope") return "job-deletion";
  return "job-create";
}

function planTransitionContext(
  transition: WorkspaceContextTransition,
  plan: WorkspaceContextActivePlan
): TransitionEffectContext {
  return transitionContext(transition, {
    selectedJobTargetChanged:
      transition === "job-change" && plan.consequences.length > 0,
    jobCreateCanChangeScope:
      transition === "analysis-kind-change" ||
      plan.consequences.some((consequence) => consequence.kind === "set-job-create-analysis-kind")
  });
}

function sameSequence<T>(left: readonly T[], right: readonly T[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index]);
}

function invalidPlan(message: string): never {
  throw new Error(`Invalid workspace context transition plan: ${message}`);
}

export function assertWorkspaceContextTransitionPlan(
  plan: unknown
): asserts plan is WorkspaceContextTransitionPlan {
  if (typeof plan !== "object" || plan === null) {
    invalidPlan("plan must be an object.");
  }

  const candidate = plan as WorkspaceContextTransitionPlan;
  if (!Array.isArray(candidate.requestOwners) ||
      !Array.isArray(candidate.consequences) ||
      !Array.isArray(candidate.followUps)) {
    invalidPlan("effect collections must be arrays.");
  }

  if (candidate.transition === null) {
    if (
      candidate.requestOwners.length !== 0 ||
      candidate.consequences.length !== 0 ||
      candidate.followUps.length !== 0
    ) {
      invalidPlan("the no-op transition cannot carry effects.");
    }
    return;
  }

  if (!Object.prototype.hasOwnProperty.call(REQUEST_TRANSITION_MATRIX, candidate.transition)) {
    invalidPlan("transition is not in the transition topology.");
  }
  if (
    candidate.requestOwners.length === 0 &&
    candidate.consequences.length === 0 &&
    candidate.followUps.length === 0
  ) {
    invalidPlan("an active transition must carry an effect.");
  }

  const activePlan = candidate as WorkspaceContextActivePlan;
  const context = planTransitionContext(activePlan.transition, activePlan);
  const expectedOwners = requestOwnersForTransition(activePlan.transition, context);
  if (activePlan.requestOwners.length > 0 && !sameSequence(activePlan.requestOwners, expectedOwners)) {
    invalidPlan("request owners do not match the request topology.");
  }

  expectConsequenceSetCoversFeatureTopology(
    activePlan.transition,
    context,
    activePlan.consequences
  );
}

function plan(
  transition: WorkspaceContextTransition,
  context: TransitionEffectContext,
  consequences: readonly WorkspaceContextConsequence[],
  followUps: readonly WorkspaceContextFollowUp[] = NO_FOLLOW_UPS
): WorkspaceContextActivePlan {
  expectConsequenceSetCoversFeatureTopology(transition, context, consequences);
  const requestOwners = requestOwnersForTransition(transition, context);
  return Object.freeze({
    transition,
    requestOwners,
    consequences: Object.freeze([...consequences].map((consequence) =>
      Object.isFrozen(consequence) ? consequence : Object.freeze(consequence)
    )),
    followUps: Object.freeze([...followUps].map((followUp) =>
      Object.isFrozen(followUp) ? followUp : Object.freeze(followUp)
    ))
  });
}

function planCandidate(workflow: JobCreateWorkflow): JobCreateScopeEditCandidate | null {
  return jobCreateCanChangeScope(workflow) ? workflow : null;
}

function canChangeJobCreateScope(jobCreate: JobCreateWorkflow): boolean {
  return jobCreateCanChangeScope(jobCreate);
}

export function planCredentialChange(credentialInstalled: boolean): WorkspaceContextActivePlan {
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
    { kind: "reset-analysis-results" },
    { kind: "reset-execution-attempts" },
    { kind: "reset-job-cancellation" },
    { kind: "reset-job-deletion", reason: "credential-change" },
    { kind: "reset-job-create", reason: "credential-change" }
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
    { kind: "reset-analysis-results" },
    { kind: "reset-execution-attempts" },
    { kind: "reset-job-cancellation" },
    { kind: "reset-job-deletion", reason: "origin-change" },
    { kind: "reset-job-create", reason: "origin-change" }
  ]);
}

export function planProjectChange(input: Readonly<{
  selectionChanged: boolean;
  projectSelected: boolean;
  jobCreate: JobCreateWorkflow;
}>): WorkspaceContextTransitionPlan {
  if (!input.selectionChanged) return NO_WORKSPACE_CONTEXT_TRANSITION;
  const transition: WorkspaceContextTransition = "project-change";
  const context = transitionContext(transition, {
    jobCreateCanChangeScope: canChangeJobCreateScope(input.jobCreate)
  });
  const candidate = planCandidate(input.jobCreate);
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
  return plan(transition, context, [
    { kind: "reset-analysis-provider-discovery" },
    {
      kind: "set-job-create-analysis-kind",
      candidate,
      analysisKindRef: input.analysisKindRef
    }
  ]);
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
    const followUps: WorkspaceContextFollowUp[] = [];
    if (input.detailCandidate !== null) {
      followUps.push({
        kind: "read-selected-job-detail",
        candidate: input.detailCandidate
      });
    }
    followUps.push({ kind: "refresh-selected-job-results" });
    return plan(transition, context, [
      { kind: "reset-job-provider-selection", reason: "job-change" },
      { kind: "clear-resolved-job-description-update" },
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

  return plan(transition, context, NO_CONSEQUENCES,
    input.detailCandidate === null
      ? NO_FOLLOW_UPS
      : [{ kind: "read-selected-job-detail", candidate: input.detailCandidate }]
  );
}
