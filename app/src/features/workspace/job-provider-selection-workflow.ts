import type {
  JobProviderSelectionReadResult
} from "../../api/job-provider-selection-read";
import type {
  JobProviderSelectionUpdateResult
} from "../../api/job-provider-selection-update";
import {
  canonicalJobProviderSelection
} from "../../api/contract";
import type { ProviderRef } from "../../api/provider-ref";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "./job-request-scope";

type ReadFailure = Readonly<{ message: string }>;
type UpdateRejected = Extract<
  JobProviderSelectionUpdateResult,
  { status: "rejected" }
>;
type UpdateUnconfirmed = Extract<
  JobProviderSelectionUpdateResult,
  { status: "unconfirmed" }
>;

type Scoped = Readonly<{ scope: JobRequestScope }>;
type CurrentSelection = Scoped & Readonly<{
  currentProviderRefs: readonly ProviderRef[];
}>;
type IntendedSelection = Readonly<{
  intendedProviderRefs: readonly ProviderRef[];
}>;

type UnconfirmedRecovery = IntendedSelection & Readonly<{
  outcome: UpdateUnconfirmed;
  lastReadFailure?: ReadFailure;
}>;
type Unconfirmed = Scoped & UnconfirmedRecovery & Readonly<{
  status: "unconfirmed";
}>;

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
      outcome: UpdateRejected;
    })
  | Unconfirmed
  | (CurrentSelection & IntendedSelection & {
      status: "observed";
      uncertainty: UpdateUnconfirmed;
    });

type Reading = Extract<JobProviderSelectionWorkflow, { status: "reading" }>;
type ReadyToDraft = Extract<
  JobProviderSelectionWorkflow,
  { status: "ready" | "committed" | "rejected" | "observed" }
>;
type Draft = Extract<JobProviderSelectionWorkflow, { status: "draft" }>;
type ReplacePreview = Extract<
  JobProviderSelectionWorkflow,
  { status: "preview-replace" }
>;
type ClearPreview = Extract<
  JobProviderSelectionWorkflow,
  { status: "preview-clear" }
>;
type Preparing = Extract<
  JobProviderSelectionWorkflow,
  { status: "preparing" }
>;
type Running = Extract<JobProviderSelectionWorkflow, { status: "running" }>;
type PreparationFailed = Extract<
  JobProviderSelectionWorkflow,
  { status: "preparation-failed" }
>;

/**
 * Starts an explicit read unless an edit or update owns the workflow. An
 * uncertain outcome can be observed only under the exact authority that made
 * the update.
 */
export function beginJobProviderSelectionRead(
  state: JobProviderSelectionWorkflow,
  scope: JobRequestScope
): Reading | undefined {
  if (state.status === "preparing" || state.status === "running") {
    return undefined;
  }
  if (
    state.status === "draft" ||
    state.status === "preview-replace" ||
    state.status === "preview-clear" ||
    state.status === "preparation-failed"
  ) {
    return undefined;
  }
  if (
    state.status === "unconfirmed" &&
    !sameJobRequestScope(state.scope, scope)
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
  result: JobProviderSelectionUpdateResult
): JobProviderSelectionWorkflow {
  if (current !== running) return current;
  if (result.status === "committed") {
    return {
      status: "committed",
      scope: running.scope,
      currentProviderRefs: result.response.providerRefs,
      httpStatus: result.httpStatus
    };
  }
  if (result.status === "rejected") {
    return {
      status: "rejected",
      scope: running.scope,
      currentProviderRefs: running.currentProviderRefs,
      intendedProviderRefs: running.intendedProviderRefs,
      outcome: result
    };
  }
  return {
    status: "unconfirmed",
    scope: running.scope,
    intendedProviderRefs: running.intendedProviderRefs,
    outcome: result
  };
}

export function jobProviderSelectionReadCurrentTarget(
  state: Unconfirmed,
  currentScope: JobRequestScope
): JobRequestScope | undefined {
  return sameJobRequestScope(state.scope, currentScope)
    ? state.scope
    : undefined;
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
 * Clears context-local GET evidence without touching mutation states. Before
 * PUT is admitted, context changes must discard pre-handoff mutation state and
 * transfer post-handoff uncertainty to a separate recovery owner.
 */
export function clearJobProviderSelectionReadState(
  state: JobProviderSelectionWorkflow
): JobProviderSelectionWorkflow {
  if (state.status === "reading" && state.recovery !== undefined) {
    return { status: "unconfirmed", scope: state.scope, ...state.recovery };
  }
  return state.status === "idle" ||
      state.status === "reading" ||
      state.status === "read-failed" ||
      state.status === "ready"
    ? { status: "idle" }
    : state;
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
