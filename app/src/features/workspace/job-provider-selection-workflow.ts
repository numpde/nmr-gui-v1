/**
 * Owns the operator-visible read, edit, confirmation, and recovery states for
 * one Job provider set. API adapters retain protocol-specific result details.
 */
import type {
  JobProviderSelectionReadResult
} from "../../api/job-provider-selection-read";
import {
  canonicalJobProviderSelection
} from "../../api/job-provider-selection-response";
import type { ProviderRef } from "../../api/provider-ref";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "./job-request-scope";
import type { RefreshRecency } from "./refresh-recency";

type ReadFailure = Readonly<{ message: string }>;
type RejectionEvidence = Readonly<{ httpStatus: number; summary: string }>;
type UnconfirmedEvidence = Readonly<{ message: string }>;

export type JobProviderSelectionUpdateSettlement =
  | Readonly<{
      kind: "committed";
      httpStatus: 200;
      currentProviderRefs: readonly ProviderRef[];
    }>
  | Readonly<{
      kind: "rejected";
      httpStatus: number;
      summary: string;
    }>
  | Readonly<{ kind: "unconfirmed"; message: string }>;

type Scoped = Readonly<{ scope: JobRequestScope }>;
type CurrentSelection = Scoped & Readonly<{
  currentProviderRefs: readonly ProviderRef[];
}>;
type IntendedSelection = Readonly<{
  intendedProviderRefs: readonly ProviderRef[];
}>;

type UnconfirmedRecovery = IntendedSelection & Readonly<{
  outcome: UnconfirmedEvidence;
  lastReadFailure?: ReadFailure;
}>;
type Unconfirmed = Scoped & UnconfirmedRecovery & Readonly<{
  status: "unconfirmed";
}>;
export type JobProviderSelectionUnconfirmed = Unconfirmed;

export type JobProviderSelectionWorkflow =
  | { status: "idle" }
  | (Scoped & {
      status: "reading";
      recovery?: UnconfirmedRecovery;
      currentProviderRefs?: readonly ProviderRef[];
    })
  | (Scoped & {
      status: "read-failed";
      failure: ReadFailure;
      currentProviderRefs?: readonly ProviderRef[];
    })
  | (CurrentSelection & { status: "ready" })
  | (CurrentSelection & {
      status: "draft";
      draftProviderRefs: readonly ProviderRef[];
    })
  | (CurrentSelection & IntendedSelection & { status: "preview-replace" })
  | (CurrentSelection & {
      status: "preview-clear";
      intendedProviderRefs: readonly ProviderRef[];
    })
  | (CurrentSelection & IntendedSelection & {
      status: "preparing";
      confirmation: "replace-all" | "clear-all";
    })
  | (CurrentSelection & IntendedSelection & {
      status: "preparation-failed";
      confirmation: "replace-all" | "clear-all";
      message: string;
    })
  | (CurrentSelection & IntendedSelection & {
      status: "running";
      confirmation: "replace-all" | "clear-all";
    })
  | (CurrentSelection & { status: "committed"; httpStatus: 200 })
  | (CurrentSelection & IntendedSelection & {
      status: "rejected";
      outcome: RejectionEvidence;
    })
  | Unconfirmed
  | (CurrentSelection & IntendedSelection & {
      status: "observed";
      uncertainty: UnconfirmedEvidence;
    });

export type JobProviderSelectionState = RefreshRecency & Readonly<{
  workflow: JobProviderSelectionWorkflow;
  recovery: JobProviderSelectionUnconfirmed | null;
}>;

export type JobProviderSelectionReading = Extract<
  JobProviderSelectionWorkflow,
  { status: "reading" }
>;
export type JobProviderSelectionReadyToEdit = Extract<
  JobProviderSelectionWorkflow,
  { status: "ready" | "committed" | "rejected" | "observed" }
>;
export type JobProviderSelectionDraft = Extract<
  JobProviderSelectionWorkflow,
  { status: "draft" }
>;
export type JobProviderSelectionReplacePreview = Extract<
  JobProviderSelectionWorkflow,
  { status: "preview-replace" }
>;
export type JobProviderSelectionClearPreview = Extract<
  JobProviderSelectionWorkflow,
  { status: "preview-clear" }
>;
export type JobProviderSelectionPreview =
  | JobProviderSelectionReplacePreview
  | JobProviderSelectionClearPreview;
export type JobProviderSelectionPreparing = Extract<
  JobProviderSelectionWorkflow,
  { status: "preparing" }
>;
export type JobProviderSelectionRunning = Extract<
  JobProviderSelectionWorkflow,
  { status: "running" }
>;
export type JobProviderSelectionPreparationFailed = Extract<
  JobProviderSelectionWorkflow,
  { status: "preparation-failed" }
>;
export type JobProviderSelectionCancelableEdit =
  | JobProviderSelectionDraft
  | JobProviderSelectionPreview
  | JobProviderSelectionPreparationFailed;

type Reading = JobProviderSelectionReading;
type ReadyToDraft = JobProviderSelectionReadyToEdit;
type Draft = JobProviderSelectionDraft;
type ReplacePreview = JobProviderSelectionReplacePreview;
type ClearPreview = JobProviderSelectionClearPreview;
type Preparing = JobProviderSelectionPreparing;
type Running = JobProviderSelectionRunning;
type PreparationFailed = JobProviderSelectionPreparationFailed;

export function jobProviderSelectionEditIsCancelable(
  workflow: JobProviderSelectionWorkflow
): workflow is JobProviderSelectionCancelableEdit {
  return workflow.status === "draft" ||
    workflow.status === "preview-replace" ||
    workflow.status === "preview-clear" ||
    workflow.status === "preparation-failed";
}

export function jobProviderSelectionEditIsActive(
  workflow: JobProviderSelectionWorkflow
): boolean {
  return jobProviderSelectionEditIsCancelable(workflow) ||
    jobProviderSelectionMutationLocksContext(workflow);
}

/**
 * Starts an explicit read unless an edit or update owns the workflow. An
 * uncertain outcome can be observed by an authorized credential reading the
 * exact API-origin, Project, and Job resource targeted by the update.
 */
export function beginJobProviderSelectionRead(
  state: JobProviderSelectionWorkflow,
  scope: JobRequestScope
): Reading | undefined {
  if (jobProviderSelectionEditIsActive(state)) {
    return undefined;
  }
  if (
    state.status === "unconfirmed" &&
    !sameJobProviderSelectionResource(state.scope, scope)
  ) {
    return undefined;
  }
  const currentProviderRefs = currentJobProviderSelection(state, scope);
  return {
    status: "reading",
    scope,
    ...(currentProviderRefs === undefined
      ? {}
      : { currentProviderRefs }),
    ...(state.status === "unconfirmed"
      ? { recovery: unconfirmedRecovery(state) }
      : {})
  };
}

/**
 * Applies a read result after the signed-request owner has admitted the exact
 * active attempt. Stale attempts must be suppressed before this transition so
 * they cannot publish either operator state or developer evidence.
 */
export function recordJobProviderSelectionRead(
  reading: Reading,
  result: Extract<JobProviderSelectionReadResult, { status: "success" }> |
    ReadFailure
): JobProviderSelectionWorkflow {
  if (!("status" in result)) {
    return reading.recovery === undefined
      ? {
          status: "read-failed",
          scope: reading.scope,
          failure: result,
          ...(reading.currentProviderRefs === undefined
            ? {}
            : { currentProviderRefs: reading.currentProviderRefs })
        }
      : {
          status: "unconfirmed",
          scope: reading.scope,
          ...reading.recovery,
          lastReadFailure: result
        };
  }
  const currentProviderRefs = result.response.providerRefs;
  if (reading.recovery === undefined) {
    return { status: "ready", scope: reading.scope, currentProviderRefs };
  }
  return observedAfterUncertainty(
    reading.scope,
    reading.recovery,
    currentProviderRefs
  );
}

export function beginJobProviderSelectionDraft(state: ReadyToDraft): Draft {
  return {
    status: "draft",
    scope: state.scope,
    currentProviderRefs: state.currentProviderRefs,
    draftProviderRefs: state.currentProviderRefs
  };
}

/** Discards an unsubmitted edit and restores the last confirmed selection. */
export function cancelJobProviderSelectionDraft(state: Draft): JobProviderSelectionWorkflow {
  return {
    status: "ready",
    scope: state.scope,
    currentProviderRefs: state.currentProviderRefs
  };
}

export function replaceJobProviderSelectionDraft(
  state: Draft,
  providerRefs: readonly unknown[]
): Draft {
  return { ...state, draftProviderRefs: canonicalJobProviderSelection(providerRefs) };
}

export function previewJobProviderSelectionDraft(
  state: Draft
): ReplacePreview | ClearPreview | undefined {
  if (sameCanonicalSelection(state.currentProviderRefs, state.draftProviderRefs)) {
    return undefined;
  }
  return state.draftProviderRefs.length === 0
    ? {
        status: "preview-clear",
        scope: state.scope,
        currentProviderRefs: state.currentProviderRefs,
        intendedProviderRefs: canonicalJobProviderSelection([])
      }
    : {
        status: "preview-replace",
        scope: state.scope,
        currentProviderRefs: state.currentProviderRefs,
        intendedProviderRefs: state.draftProviderRefs
      };
}

export function confirmJobProviderSelectionReplacement(
  state: ReplacePreview
): Preparing {
  return { ...state, status: "preparing", confirmation: "replace-all" };
}

export function confirmJobProviderSelectionClear(
  state: ClearPreview
): Preparing {
  return { ...state, status: "preparing", confirmation: "clear-all" };
}

export function cancelJobProviderSelectionPreview(
  state: ReplacePreview | ClearPreview
): Draft {
  return {
    status: "draft",
    scope: state.scope,
    currentProviderRefs: state.currentProviderRefs,
    draftProviderRefs: state.intendedProviderRefs
  };
}

export function markJobProviderSelectionUpdateRunning(
  current: JobProviderSelectionWorkflow,
  preparing: Preparing
): Running | undefined {
  return current === preparing
    ? {
        ...preparing,
        status: "running"
      }
    : undefined;
}

export function recordJobProviderSelectionPreparationFailure(
  current: JobProviderSelectionWorkflow,
  preparing: Preparing,
  message: string
): JobProviderSelectionWorkflow {
  return current === preparing
    ? { ...preparing, status: "preparation-failed", message }
    : current;
}

export function returnToJobProviderSelectionPreview(
  state: PreparationFailed
): ReplacePreview | ClearPreview {
  const preview = {
    scope: state.scope,
    currentProviderRefs: state.currentProviderRefs,
    intendedProviderRefs: state.intendedProviderRefs
  };
  return state.confirmation === "clear-all"
    ? { ...preview, status: "preview-clear" }
    : { ...preview, status: "preview-replace" };
}

export function recordJobProviderSelectionUpdateResult(
  current: JobProviderSelectionWorkflow,
  running: Running,
  result: JobProviderSelectionUpdateSettlement
): JobProviderSelectionWorkflow {
  if (current !== running) return current;
  if (result.kind === "committed") {
    return {
      status: "committed",
      scope: running.scope,
      currentProviderRefs: result.currentProviderRefs,
      httpStatus: result.httpStatus
    };
  }
  if (result.kind === "rejected") {
    return {
      status: "rejected",
      scope: running.scope,
      currentProviderRefs: running.currentProviderRefs,
      intendedProviderRefs: running.intendedProviderRefs,
      outcome: { httpStatus: result.httpStatus, summary: result.summary }
    };
  }
  return {
    status: "unconfirmed",
    scope: running.scope,
    intendedProviderRefs: running.intendedProviderRefs,
    outcome: { message: result.message }
  };
}

/** Records a workspace-port failure without pretending it was a network result. */
export function recordJobProviderSelectionPortFailure(
  current: JobProviderSelectionWorkflow,
  running: Running,
  message: string
): JobProviderSelectionWorkflow {
  return current === running
    ? {
        status: "unconfirmed",
        scope: running.scope,
        intendedProviderRefs: running.intendedProviderRefs,
        outcome: { message }
      }
    : current;
}

export function jobProviderSelectionWorkflowScope(
  state: JobProviderSelectionWorkflow
): JobRequestScope | undefined {
  return state.status === "idle" ? undefined : state.scope;
}

/** Returns confirmed provider refs only when they belong to the requested Job authority. */
export function currentJobProviderSelection(
  state: JobProviderSelectionWorkflow,
  scope: JobRequestScope
): readonly ProviderRef[] | undefined {
  const stateScope = jobProviderSelectionWorkflowScope(state);
  return stateScope !== undefined &&
      sameJobRequestScope(stateScope, scope) &&
      "currentProviderRefs" in state
    ? state.currentProviderRefs
    : undefined;
}

/**
 * Correlates recovery to the durable API resource, not the credential revision
 * that happened to submit the uncertain PUT. Any credential authorized to GET
 * that same resource can resolve the retained evidence.
 */
export function sameJobProviderSelectionResource(
  left: JobRequestScope,
  right: JobRequestScope
): boolean {
  return left.apiOrigin === right.apiOrigin &&
    left.projectRef === right.projectRef &&
    left.jobRef === right.jobRef;
}

/**
 * Returns mutation uncertainty that must outlive a Job-context change. Reads
 * performed to resolve an uncertain PUT carry the same evidence until they
 * settle, so cancellation cannot erase the unknown outcome.
 */
export function jobProviderSelectionRecovery(
  state: JobProviderSelectionWorkflow
): JobProviderSelectionUnconfirmed | undefined {
  if (state.status === "unconfirmed") return state;
  if (state.status === "reading" && state.recovery !== undefined) {
    return { status: "unconfirmed", scope: state.scope, ...state.recovery };
  }
  return undefined;
}

export type JobProviderSelectionContextChange =
  | "credential-change"
  | "origin-change"
  | "project-change"
  | "job-change";

/**
 * Discards pre-handoff work on a context change, but converts an in-flight PUT
 * into retained recovery evidence because request effects may already exist.
 */
export function resetJobProviderSelectionForContext(
  state: JobProviderSelectionWorkflow,
  reason: JobProviderSelectionContextChange
): Readonly<{
  workflow: JobProviderSelectionWorkflow;
  recovery?: JobProviderSelectionUnconfirmed;
}> {
  const existingRecovery = jobProviderSelectionRecovery(state);
  const recovery = state.status === "running"
    ? {
        status: "unconfirmed" as const,
        scope: state.scope,
        intendedProviderRefs: state.intendedProviderRefs,
        outcome: {
          message: contextChangeUncertaintyMessage(reason)
        }
      }
    : existingRecovery;
  return {
    workflow: { status: "idle" },
    ...(recovery === undefined ? {} : { recovery })
  };
}

/** Locks authority only while a PUT is being prepared or is in flight. */
export function jobProviderSelectionMutationLocksContext(
  state: JobProviderSelectionWorkflow
): boolean {
  return state.status === "preparing" || state.status === "running";
}

/** Reports mutation evidence that should warn before this tab is discarded. */
export function jobProviderSelectionHasTabLocalRecovery(
  state: JobProviderSelectionWorkflow
): boolean {
  return state.status === "running" ||
    state.status === "unconfirmed" ||
    (state.status === "reading" && state.recovery !== undefined);
}

type Observed = Extract<
  JobProviderSelectionWorkflow,
  { status: "observed" }
>;

export function jobProviderSelectionComparison(
  state: Observed
): "matches-intended" | "differs" {
  return sameCanonicalSelection(
    state.intendedProviderRefs,
    state.currentProviderRefs
  ) ? "matches-intended" : "differs";
}

function observedAfterUncertainty(
  scope: JobRequestScope,
  recovery: UnconfirmedRecovery,
  currentProviderRefs: readonly ProviderRef[]
): JobProviderSelectionWorkflow {
  return {
    status: "observed",
    scope,
    intendedProviderRefs: recovery.intendedProviderRefs,
    currentProviderRefs,
    uncertainty: recovery.outcome
  };
}

function unconfirmedRecovery(state: Unconfirmed): UnconfirmedRecovery {
  return {
    intendedProviderRefs: state.intendedProviderRefs,
    outcome: state.outcome,
    ...(state.lastReadFailure === undefined
      ? {}
      : { lastReadFailure: state.lastReadFailure })
  };
}

function sameCanonicalSelection(
  left: readonly ProviderRef[],
  right: readonly ProviderRef[]
): boolean {
  return left.length === right.length &&
    left.every((providerRef, index) => providerRef === right[index]);
}

/**
 * @displayWhen Provider-selection context changes while an update is in flight.
 * @evidence The request may already have reached the API; a current read is required before another replacement selection.
 */
function contextChangeUncertaintyMessage(
  reason: JobProviderSelectionContextChange
): string {
  const changed = reason === "origin-change"
    ? "API origin"
    : reason === "credential-change"
      ? "signing credential"
      : reason === "project-change"
        ? "Project"
        : "selected Job";
  return `The API may have received the provider selection update before the ${changed} changed. The provider selection may already have changed. Load the current provider selection before making another change.`;
}
