import {
  hasUnresolvedJobCancellationEvidence,
  jobCancellationAttempt,
  resetJobCancellationForContextChange,
  type JobCancellationPreparing,
  type JobCancellationRunning,
  type JobCancellationSettled,
  type JobCancellationState
} from "./job-cancellation-workflow";
import {
  publishMutationRecord,
  reviseMutationRecord,
  unpinMutationRecord,
  type MutationEvidenceRecord
} from "./mutation-evidence-ledger";

type UnconfirmedWorkflow = Extract<
  JobCancellationState,
  { status: "unconfirmed" }
>;

export type JobCancellationRuntimeState<Snapshot> = Readonly<{
  workflow: JobCancellationState;
  evidence?: MutationEvidenceRecord<Snapshot>;
  activeHandoffRunId?: number;
}>;

export function createJobCancellationRuntime<Snapshot>(): JobCancellationRuntimeState<Snapshot> {
  return { workflow: { status: "idle" } };
}

export function transitionJobCancellationRuntime<Snapshot>(
  state: JobCancellationRuntimeState<Snapshot>,
  workflow: JobCancellationState
): JobCancellationRuntimeState<Snapshot> {
  if (workflow === state.workflow) return state;
  if (workflow.status === "running") {
    throw new Error(
      "Job-cancellation running state requires an admitted request handoff."
    );
  }
  return {
    workflow,
    ...(state.evidence === undefined ? {} : { evidence: state.evidence })
  };
}

export function discardJobCancellationEvidence<Snapshot>(
  state: JobCancellationRuntimeState<Snapshot>
): JobCancellationRuntimeState<Snapshot> {
  if (state.workflow.status === "running") {
    throw new Error("Cannot discard evidence for a running Job cancellation.");
  }
  return state.evidence === undefined && state.activeHandoffRunId === undefined
    ? state
    : { workflow: state.workflow };
}

export function recordJobCancellationHandoff<Snapshot>(
  state: JobCancellationRuntimeState<Snapshot>,
  preparing: JobCancellationPreparing,
  running: JobCancellationRunning,
  snapshot: Snapshot,
  mutationRunId: number
): JobCancellationRuntimeState<Snapshot> {
  if (
    state.workflow !== preparing ||
    !sameJobCancellationAttempt(preparing, running) ||
    preparing.resume !== running.resume
  ) return state;
  return {
    workflow: running,
    evidence: publishMutationRecord(
      state.evidence,
      snapshot,
      mutationRunId,
      preparing.resume === "unconfirmed" ? "retry" : "initial"
    ),
    activeHandoffRunId: mutationRunId
  };
}

export function recordJobCancellationSettled<Snapshot>(
  state: JobCancellationRuntimeState<Snapshot>,
  running: JobCancellationRunning,
  outcome: JobCancellationSettled,
  snapshot: Snapshot,
  mutationRunId: number
): JobCancellationRuntimeState<Snapshot> {
  if (
    state.workflow !== running ||
    state.activeHandoffRunId !== mutationRunId ||
    !sameJobCancellationAttempt(running, outcome)
  ) return state;
  const publication = outcome.status === "unconfirmed"
    ? running.resume === "unconfirmed" ? "retry" : "initial"
    : "resolved";
  return {
    workflow: outcome,
    evidence: publishMutationRecord(
      state.evidence,
      snapshot,
      mutationRunId,
      publication
    )
  };
}

export function stopWaitingForJobCancellationRuntime<Snapshot>(
  state: JobCancellationRuntimeState<Snapshot>,
  running: JobCancellationRunning,
  stopped: UnconfirmedWorkflow,
  revise: (snapshot: Snapshot) => Snapshot
): JobCancellationRuntimeState<Snapshot> {
  const mutationRunId = state.activeHandoffRunId;
  if (
    state.workflow !== running ||
    mutationRunId === undefined ||
    !sameJobCancellationAttempt(running, stopped)
  ) return state;
  const evidence = reviseMutationRecord(state.evidence, mutationRunId, revise);
  if (evidence === undefined) {
    throw new Error("Stopped Job-cancellation handoff has no evidence record.");
  }
  return { workflow: stopped, evidence };
}

export function unpinJobCancellationEvidence<Snapshot>(
  state: JobCancellationRuntimeState<Snapshot>,
  workflow: JobCancellationState = state.workflow
): JobCancellationRuntimeState<Snapshot> {
  if (workflow.status === "running") {
    throw new Error("Cannot resolve evidence for a running Job cancellation.");
  }
  const evidence = unpinMutationRecord(state.evidence);
  if (workflow === state.workflow && evidence === state.evidence) return state;
  return evidence === undefined ? { workflow } : { workflow, evidence };
}

export function resetJobCancellationRuntimeForContext<Snapshot>(
  state: JobCancellationRuntimeState<Snapshot>,
  reason: "credential-change" | "origin-change"
): JobCancellationRuntimeState<Snapshot> {
  const preserveEvidence = hasUnresolvedJobCancellationEvidence(state.workflow);
  const workflow = resetJobCancellationForContextChange(state.workflow, reason);
  return preserveEvidence
    ? transitionJobCancellationRuntime(state, workflow)
    : { workflow };
}

function sameJobCancellationAttempt(
  left: JobCancellationState,
  right: JobCancellationState
): boolean {
  const leftAttempt = jobCancellationAttempt(left);
  const rightAttempt = jobCancellationAttempt(right);
  return leftAttempt !== undefined && rightAttempt !== undefined &&
    leftAttempt.actorRef === rightAttempt.actorRef &&
    leftAttempt.apiOrigin === rightAttempt.apiOrigin &&
    leftAttempt.jobRef === rightAttempt.jobRef;
}
