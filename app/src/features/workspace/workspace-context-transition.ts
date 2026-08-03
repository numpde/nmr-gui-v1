import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import {
  jobCreateCanChangeScope,
  type JobCreateScopeEditCandidate,
  type JobCreateWorkflow
} from "./job-create-workflow";
import {
  SIGNED_REQUEST_OWNERS,
  type SignedRequestOwner
} from "./request-lifetime";
import type { SelectedJob } from "./selected-job-state";

type ContextResetReason = "credential-change" | "origin-change";

export type WorkspaceContextConsequence =
  | Readonly<{ kind: "reset-authentication-verification" }>
  | Readonly<{ kind: "reset-project-directory" }>
  | Readonly<{ kind: "reset-analysis-kind-discovery" }>
  | Readonly<{ kind: "reset-analysis-provider-discovery" }>
  | Readonly<{ kind: "reset-job-directory" }>
  | Readonly<{
      kind: "reset-job-provider-selection";
      reason: ContextResetReason | "project-change" | "job-change";
    }>
  | Readonly<{
      kind: "reset-job-description-update";
      reason: ContextResetReason;
    }>
  | Readonly<{ kind: "clear-resolved-job-description-update" }>
  | Readonly<{ kind: "reset-analysis-results" }>
  | Readonly<{ kind: "reset-execution-attempts" }>
  | Readonly<{ kind: "reset-job-cancellation" }>
  | Readonly<{
      kind: "clear-job-cancellation-feedback-outside-current-scope";
    }>
  | Readonly<{
      kind: "reset-job-create";
      reason: ContextResetReason;
    }>
  | Readonly<{
      kind: "ensure-job-create-identity-if-editing";
    }>
  | Readonly<{
      kind: "set-job-create-analysis-kind";
      candidate: JobCreateScopeEditCandidate;
      analysisKindRef: AnalysisKindRef | null;
    }>;

export type WorkspaceContextFollowUp =
  | Readonly<{ kind: "refresh-analysis-kinds" }>
  | Readonly<{ kind: "refresh-jobs" }>
  | Readonly<{
      kind: "read-selected-job-detail";
      candidate: SelectedJob;
    }>
  | Readonly<{ kind: "refresh-selected-job-results" }>;

export type WorkspaceContextTransitionPlan = Readonly<{
  requestOwners: readonly SignedRequestOwner[];
  consequences: readonly WorkspaceContextConsequence[];
  followUps: readonly WorkspaceContextFollowUp[];
}>;

const NO_REQUEST_OWNERS = Object.freeze([]) as readonly SignedRequestOwner[];
const NO_CONSEQUENCES = Object.freeze([]) as readonly WorkspaceContextConsequence[];
const NO_FOLLOW_UPS = Object.freeze([]) as readonly WorkspaceContextFollowUp[];

const PROJECT_CHANGE_OWNERS = Object.freeze([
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
] satisfies readonly SignedRequestOwner[]);

const ANALYSIS_KIND_CHANGE_OWNERS = Object.freeze([
  "job-create",
  "analysis-provider-list"
] satisfies readonly SignedRequestOwner[]);

const SELECTED_JOB_TARGET_CHANGE_OWNERS = Object.freeze([
  "job-read",
  "job-provider-selection-read",
  "job-provider-selection-update",
  "job-description-update",
  "execution-attempt-list",
  "result-list",
  "result-read"
] satisfies readonly SignedRequestOwner[]);

const SELECTED_JOB_IDENTITY_CONFLICT_OWNERS = Object.freeze([
  "execution-attempt-list",
  "result-list",
  "result-read"
] satisfies readonly SignedRequestOwner[]);

const SELECTED_JOB_DETAIL_INVALIDATION_OWNERS = Object.freeze([
  "job-read"
] satisfies readonly SignedRequestOwner[]);

export const NO_WORKSPACE_CONTEXT_TRANSITION = Object.freeze({
  requestOwners: NO_REQUEST_OWNERS,
  consequences: NO_CONSEQUENCES,
  followUps: NO_FOLLOW_UPS
}) satisfies WorkspaceContextTransitionPlan;

function frozenItems<Item extends object>(items: readonly Item[]): readonly Item[] {
  return Object.freeze(items.map((item) => Object.freeze(item)));
}

function plan(
  requestOwners: readonly SignedRequestOwner[],
  consequences: readonly WorkspaceContextConsequence[],
  followUps: readonly WorkspaceContextFollowUp[] = NO_FOLLOW_UPS
): WorkspaceContextTransitionPlan {
  return Object.freeze({
    requestOwners,
    consequences: frozenItems(consequences),
    followUps: frozenItems(followUps)
  });
}

function scopeCandidate(
  workflow: JobCreateWorkflow
): JobCreateScopeEditCandidate | null {
  return jobCreateCanChangeScope(workflow) ? workflow : null;
}

function workspaceResetConsequences(
  reason: ContextResetReason,
  ensureJobCreateIdentity: boolean
): readonly WorkspaceContextConsequence[] {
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
    { kind: "reset-job-create", reason },
    ...(ensureJobCreateIdentity
      ? [{ kind: "ensure-job-create-identity-if-editing" } as const]
      : [])
  ];
}

export function planCredentialChange(
  credentialInstalled: boolean
): WorkspaceContextTransitionPlan {
  return plan(
    SIGNED_REQUEST_OWNERS,
    workspaceResetConsequences("credential-change", credentialInstalled)
  );
}

export function planApiOriginChange(): WorkspaceContextTransitionPlan {
  return plan(
    SIGNED_REQUEST_OWNERS,
    workspaceResetConsequences("origin-change", false)
  );
}

export function planProjectChange(input: Readonly<{
  selectionChanged: boolean;
  projectSelected: boolean;
  jobCreate: JobCreateWorkflow;
}>): WorkspaceContextTransitionPlan {
  if (!input.selectionChanged) return NO_WORKSPACE_CONTEXT_TRANSITION;
  const candidate = scopeCandidate(input.jobCreate);
  return plan(
    PROJECT_CHANGE_OWNERS,
    [
      { kind: "reset-job-directory" },
      { kind: "reset-job-provider-selection", reason: "project-change" },
      { kind: "clear-resolved-job-description-update" },
      { kind: "reset-analysis-results" },
      { kind: "reset-execution-attempts" },
      { kind: "clear-job-cancellation-feedback-outside-current-scope" },
      { kind: "reset-analysis-kind-discovery" },
      { kind: "reset-analysis-provider-discovery" },
      ...(candidate === null
        ? []
        : [{
            kind: "set-job-create-analysis-kind",
            candidate,
            analysisKindRef: null
          } as const])
    ],
    input.projectSelected
      ? [
          { kind: "refresh-analysis-kinds" },
          { kind: "refresh-jobs" }
        ]
      : NO_FOLLOW_UPS
  );
}

export function planAnalysisKindChange(input: Readonly<{
  jobCreate: JobCreateWorkflow;
  analysisKindRef: AnalysisKindRef | null;
}>): WorkspaceContextTransitionPlan {
  const candidate = scopeCandidate(input.jobCreate);
  if (candidate === null) return NO_WORKSPACE_CONTEXT_TRANSITION;
  return plan(ANALYSIS_KIND_CHANGE_OWNERS, [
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
    return plan(
      SELECTED_JOB_TARGET_CHANGE_OWNERS,
      [
        { kind: "reset-job-provider-selection", reason: "job-change" },
        { kind: "clear-resolved-job-description-update" },
        { kind: "clear-job-cancellation-feedback-outside-current-scope" },
        { kind: "reset-analysis-results" },
        { kind: "reset-execution-attempts" }
      ],
      [
        ...(input.detailCandidate === null
          ? []
          : [{
              kind: "read-selected-job-detail",
              candidate: input.detailCandidate
            } as const]),
        { kind: "refresh-selected-job-results" }
      ]
    );
  }
  if (input.enteredConflict) {
    return plan(
      SELECTED_JOB_IDENTITY_CONFLICT_OWNERS,
      [
        { kind: "reset-execution-attempts" },
        { kind: "reset-analysis-results" }
      ]
    );
  }
  if (!input.detailReadInvalidated) return NO_WORKSPACE_CONTEXT_TRANSITION;
  return plan(
    SELECTED_JOB_DETAIL_INVALIDATION_OWNERS,
    NO_CONSEQUENCES,
    input.detailCandidate === null
      ? NO_FOLLOW_UPS
      : [{
          kind: "read-selected-job-detail",
          candidate: input.detailCandidate
        }]
  );
}
