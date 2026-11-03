import { reconcileResourceValue } from "./resource-revalidation";
import type { JobProviderSelectionReadResult } from "../../api/job-provider-selection-read";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  beginJobProviderSelectionDraft,
  beginJobProviderSelectionRead,
  cancelJobProviderSelectionDraft,
  cancelJobProviderSelectionPreview,
  confirmJobProviderSelectionClear,
  confirmJobProviderSelectionReplacement,
  markJobProviderSelectionUpdateRunning,
  previewJobProviderSelectionDraft,
  recordJobProviderSelectionPreparationFailure,
  recordJobProviderSelectionPortFailure,
  recordJobProviderSelectionRead,
  recordJobProviderSelectionUpdateResult,
  type JobProviderSelectionUpdateSettlement,
  replaceJobProviderSelectionDraft,
  resetJobProviderSelectionForContext,
  returnToJobProviderSelectionPreview,
  jobProviderSelectionRecovery,
  jobProviderSelectionWorkflowScope,
  sameJobProviderSelectionResource,
  type JobProviderSelectionCancelableEdit,
  type JobProviderSelectionContextChange,
  type JobProviderSelectionDraft,
  type JobProviderSelectionPreparing,
  type JobProviderSelectionPreview,
  type JobProviderSelectionReadyToEdit,
  type JobProviderSelectionReading,
  type JobProviderSelectionRunning,
  type JobProviderSelectionState,
  type JobProviderSelectionUnconfirmed,
  type JobProviderSelectionWorkflow
} from "./job-provider-selection-workflow";
import {
  carryRefreshRecency,
  currentRefreshTimestamp,
  settleRefreshRecency,
  type RefreshClock
} from "./refresh-recency";

export type { JobProviderSelectionState } from "./job-provider-selection-workflow";
import { sameJobRequestScope, type JobRequestScope } from "./job-request-scope";

type PublicStateController = Pick<
  PublishedStateController<JobProviderSelectionState>,
  "read" | "subscribe"
>;
type Reading = JobProviderSelectionReading;
type Preparing = JobProviderSelectionPreparing;
type Running = JobProviderSelectionRunning;
type ReadyToEdit = JobProviderSelectionReadyToEdit;
type Draft = JobProviderSelectionDraft;
type Preview = JobProviderSelectionPreview;
type CancelableEdit = JobProviderSelectionCancelableEdit;
type ReadOutcome = Extract<
  JobProviderSelectionReadResult,
  { status: "success" }
> | Readonly<{ message: string }>;

export type JobProviderSelectionController = PublicStateController & Readonly<{
  beginRead: (scope: JobRequestScope) => Reading | undefined;
  recordRead: (reading: Reading, result: ReadOutcome) => JobProviderSelectionWorkflow | undefined;
  admitEdit: (candidate: ReadyToEdit) => ReadyToEdit | undefined;
  beginEdit: (candidate: ReadyToEdit) => Draft | undefined;
  replaceDraft: (candidate: Draft, providerRefs: readonly unknown[]) => Draft | undefined;
  previewDraft: (candidate: Draft) => Preview | undefined;
  cancelEdit: (candidate: CancelableEdit) => JobProviderSelectionWorkflow | undefined;
  confirmPreview: (candidate: Preview) => Preparing | undefined;
  recordPreparationFailure: (preparing: Preparing, message: string) => JobProviderSelectionWorkflow | undefined;
  recordHandoff: (preparing: Preparing) => Running | undefined;
  recordUpdateResult: (
    running: Running,
    result: JobProviderSelectionUpdateSettlement
  ) => JobProviderSelectionWorkflow | undefined;
  recordPortFailure: (running: Running, message: string) => JobProviderSelectionUnconfirmed | undefined;
  resetForContext: (reason: JobProviderSelectionContextChange) => JobProviderSelectionState;
}>;

const initialState: JobProviderSelectionState = {
  workflow: { status: "idle" },
  recovery: null
};

function validateInitialState(initial: JobProviderSelectionState) {
  if (["reading", "preparing", "running"].includes(initial.workflow.status)) {
    throw new Error(
      `Job provider selection cannot start with an active ${initial.workflow.status} workflow.`
    );
  }
  validateState(initial);
}

function validateState(state: JobProviderSelectionState) {
  if (
    state.workflow.status === "idle" &&
    state.lastRefreshedAt !== undefined
  ) {
    throw new Error(
      "Idle Job provider selection cannot retain refresh recency."
    );
  }
  if (state.recovery !== null && jobProviderSelectionRecovery(state.workflow) !== undefined) {
    throw new Error(
      "Job provider selection produced recovery in both its workflow and controller state."
    );
  }
  return state;
}

export function createJobProviderSelectionController(
  initial: JobProviderSelectionState = initialState,
  now: RefreshClock = currentRefreshTimestamp
): JobProviderSelectionController {
  validateInitialState(initial);
  const state = createPublishedStateController(initial);

  function admittedEdit(
    current: JobProviderSelectionState,
    candidate: ReadyToEdit
  ): ReadyToEdit | undefined {
    return current.workflow === candidate && current.recovery === null
      ? candidate
      : undefined;
  }

  const reviseWorkflow = <Result>(
    operation: (
      current: JobProviderSelectionState
    ) => Readonly<{ state: JobProviderSelectionState; result?: Result }>
  ): Result | undefined => {
    let result: Result | undefined;
    state.revise((current) => {
      const next = operation(current);
      result = next.result;
      return validateState(next.state);
    });
    return result;
  };

  const beginRead = (scope: JobRequestScope) => reviseWorkflow<Reading>((current) => {
    if (current.workflow.status === "reading" && sameJobRequestScope(current.workflow.scope, scope)) {
      return { state: current };
    }
    const workflowRecovery = jobProviderSelectionRecovery(current.workflow) ?? null;
    const retained = current.recovery ?? workflowRecovery;
    const readSource = retained !== null &&
        sameJobProviderSelectionResource(retained.scope, scope)
      ? retained
      : current.workflow;
    const reading = beginJobProviderSelectionRead(readSource, scope);
    const previousScope = jobProviderSelectionWorkflowScope(current.workflow);
    return reading === undefined
      ? { state: current }
      : {
          state: carryRefreshRecency(
            {
              workflow: reading,
              recovery: readSource === retained ? null : retained
            },
            current,
            previousScope !== undefined &&
              sameJobProviderSelectionResource(previousScope, scope)
          ),
          result: reading
        };
  });

  const recordRead = (reading: Reading, result: ReadOutcome) =>
    reviseWorkflow<JobProviderSelectionWorkflow>((current) => {
      if (current.workflow !== reading) return { state: current };
      const settled = recordJobProviderSelectionRead(reading, result);
      const next = "currentProviderRefs" in reading && "currentProviderRefs" in settled
        ? { ...settled, currentProviderRefs: reconcileResourceValue(reading.currentProviderRefs, settled.currentProviderRefs) }
        : settled;
      return {
        state: settleRefreshRecency(
          { ...current, workflow: next },
          current,
          "status" in result && result.status === "success",
          now
        ),
        result: next
      };
    });

  const admitEdit = (candidate: ReadyToEdit) =>
    admittedEdit(state.read(), candidate);

  const beginEdit = (candidate: ReadyToEdit) =>
    reviseWorkflow<Draft>((current) => {
      if (admittedEdit(current, candidate) === undefined) return { state: current };
      const next = beginJobProviderSelectionDraft(candidate);
      return { state: { ...current, workflow: next }, result: next };
    });

  const replaceDraft = (candidate: Draft, providerRefs: readonly unknown[]) =>
    reviseWorkflow<Draft>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const next = replaceJobProviderSelectionDraft(candidate, providerRefs);
      return { state: { ...current, workflow: next }, result: next };
    });

  const previewDraft = (candidate: Draft) =>
    reviseWorkflow<Preview>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const next = previewJobProviderSelectionDraft(candidate);
      return next === undefined
        ? { state: current }
        : { state: { ...current, workflow: next }, result: next };
    });

  const cancelEdit = (candidate: CancelableEdit) =>
    reviseWorkflow<JobProviderSelectionWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const next = candidate.status === "draft"
        ? cancelJobProviderSelectionDraft(candidate)
        : candidate.status === "preview-replace" || candidate.status === "preview-clear"
          ? cancelJobProviderSelectionPreview(candidate)
          : returnToJobProviderSelectionPreview(candidate);
      return { state: { ...current, workflow: next }, result: next };
    });

  const confirmPreview = (candidate: Preview) =>
    reviseWorkflow<Preparing>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const next = candidate.status === "preview-replace"
        ? confirmJobProviderSelectionReplacement(candidate)
        : confirmJobProviderSelectionClear(candidate);
      return { state: { ...current, workflow: next }, result: next };
    });

  const recordPreparationFailure = (preparing: Preparing, message: string) =>
    reviseWorkflow<JobProviderSelectionWorkflow>((current) => {
      const next = recordJobProviderSelectionPreparationFailure(current.workflow, preparing, message);
      return next === current.workflow
        ? { state: current }
        : { state: { ...current, workflow: next }, result: next };
    });

  const recordHandoff = (preparing: Preparing) =>
    reviseWorkflow<Running>((current) => {
      const next = markJobProviderSelectionUpdateRunning(current.workflow, preparing);
      return next === undefined
        ? { state: current }
        : { state: { ...current, workflow: next }, result: next };
    });

  const recordUpdateResult = (
    running: Running,
    result: JobProviderSelectionUpdateSettlement
  ) =>
    reviseWorkflow<JobProviderSelectionWorkflow>((current) => {
      const next = recordJobProviderSelectionUpdateResult(current.workflow, running, result);
      return next === current.workflow
        ? { state: current }
        : { state: { ...current, workflow: next }, result: next };
    });

  const recordPortFailure = (running: Running, message: string) =>
    reviseWorkflow<JobProviderSelectionUnconfirmed>((current) => {
      const next = recordJobProviderSelectionPortFailure(current.workflow, running, message);
      return next === current.workflow || next.status !== "unconfirmed"
        ? { state: current }
        : { state: { ...current, workflow: next }, result: next };
    });

  const resetForContext = (reason: JobProviderSelectionContextChange) =>
    state.revise((current) => {
      const reset = resetJobProviderSelectionForContext(current.workflow, reason);
      const next = {
        workflow: reset.workflow,
        recovery: reset.recovery ?? current.recovery
      };
      if (
        current.workflow.status === "idle" &&
        Object.is(next.recovery, current.recovery)
      ) return current;
      return Object.is(next.workflow, current.workflow) &&
          Object.is(next.recovery, current.recovery)
        ? current
        : next;
    });

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    beginRead,
    recordRead,
    admitEdit,
    beginEdit,
    replaceDraft,
    previewDraft,
    cancelEdit,
    confirmPreview,
    recordPreparationFailure,
    recordHandoff,
    recordUpdateResult,
    recordPortFailure,
    resetForContext
  });
}
