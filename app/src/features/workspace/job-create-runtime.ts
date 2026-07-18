import {
  jobCreateOwnsRecoveryAttempt,
  samePreparedJobCreateAttempt
} from "./job-create-observation";
import type {
  JobCreateAwaitingWorkflow,
  JobCreateEditingWorkflow,
  JobCreateIdentity,
  JobCreateSettledWorkflow,
  JobCreateSigningWorkflow,
  JobCreateUnconfirmedWorkflow,
  JobCreateWorkflow,
  PreparedJobCreateAttempt
} from "./job-create-workflow";
import {
  ensureJobCreateIdentity,
  recordJobCreatePortFailure,
  resetJobCreateForCredentialChange,
  resetJobCreateForOriginChange,
  sameJobCreateDraft
} from "./job-create-workflow";
import {
  publishMutationRecord,
  reviseMutationRecord,
  unpinMutationRecord,
  type MutationEvidenceRecord
} from "./mutation-evidence-ledger";

type InactiveWorkflow = Exclude<JobCreateWorkflow, JobCreateAwaitingWorkflow>;

export type JobCreateRuntimeState<Snapshot> = Readonly<
  | {
      workflow: JobCreateAwaitingWorkflow;
      evidence: MutationEvidenceRecord<Snapshot>;
      activeHandoffRunId: number;
    }
  | {
      workflow: InactiveWorkflow;
      evidence?: MutationEvidenceRecord<Snapshot>;
      activeHandoffRunId?: never;
    }
>;

export function createJobCreateRuntime<Snapshot>(
  workflow: JobCreateEditingWorkflow
): JobCreateRuntimeState<Snapshot> {
  return { workflow };
}

function transitionJobCreatePreservingEvidence<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  workflow: JobCreateWorkflow
): JobCreateRuntimeState<Snapshot> {
  if (workflow === state.workflow) return state;
  const inactive = requireInactiveWorkflow(workflow);
  return {
    workflow: inactive,
    ...(state.evidence === undefined ? {} : { evidence: state.evidence })
  };
}

export function replaceJobCreateRuntime<Snapshot>(
  workflow: JobCreateEditingWorkflow
): JobCreateRuntimeState<Snapshot> {
  return { workflow };
}

export function startJobCreateSigningRuntime<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  signing: JobCreateSigningWorkflow
): JobCreateRuntimeState<Snapshot> {
  const current = state.workflow;
  const admitted =
    (signing.resume.tag === "editing" &&
      current.tag === "editing" &&
      sameJobCreateDraft(current.draft, signing.attempt.draft)) ||
    (signing.resume.tag === "rejected" &&
      current.tag === "rejected" &&
      samePreparedJobCreateAttempt(current.attempt, signing.attempt)) ||
    (signing.resume.tag === "unconfirmed" &&
      current.tag === "unconfirmed" &&
      samePreparedJobCreateAttempt(current.attempt, signing.attempt));
  return admitted
    ? transitionJobCreatePreservingEvidence(state, signing)
    : state;
}

export function ensureJobCreateRuntimeIdentity<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  createIdentity: () => JobCreateIdentity
): JobCreateRuntimeState<Snapshot> {
  const workflow = ensureJobCreateIdentity(state.workflow, createIdentity);
  return workflow === state.workflow
    ? state
    : { workflow: requireInactiveWorkflow(workflow) };
}

export function endJobCreateBeforeHandoff<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  signing: JobCreateSigningWorkflow,
  outcome: JobCreateWorkflow
): JobCreateRuntimeState<Snapshot> {
  if (state.workflow !== signing) return state;
  const admitted =
    (signing.resume.tag === "editing" && outcome.tag === "editing") ||
    (signing.resume.tag === "rejected" && outcome.tag === "rejected") ||
    (signing.resume.tag === "unconfirmed" && outcome.tag === "unconfirmed");
  if (
    !admitted ||
    ((outcome.tag === "rejected" || outcome.tag === "unconfirmed") &&
      !samePreparedJobCreateAttempt(signing.attempt, outcome.attempt))
  ) return state;
  return signing.resume.tag === "unconfirmed"
    ? transitionJobCreatePreservingEvidence(state, outcome)
    : { workflow: outcome };
}

export function changeJobCreateTrackingRuntime<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  outcome: JobCreateWorkflow
): JobCreateRuntimeState<Snapshot> {
  const current = state.workflow;
  const admitted =
    ((current.tag === "unconfirmed" && outcome.tag === "not-tracked") ||
      (current.tag === "not-tracked" && outcome.tag === "unconfirmed")) &&
    samePreparedJobCreateAttempt(current.attempt, outcome.attempt);
  return admitted
    ? transitionJobCreatePreservingEvidence(state, outcome)
    : state;
}

export function recordJobCreateHandoff<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  signing: JobCreateSigningWorkflow,
  awaiting: JobCreateAwaitingWorkflow,
  snapshot: Snapshot,
  mutationRunId: number
): JobCreateRuntimeState<Snapshot> {
  if (
    state.workflow !== signing ||
    !samePreparedJobCreateAttempt(signing.attempt, awaiting.attempt) ||
    signing.resume !== awaiting.resume
  ) return state;
  return {
    workflow: awaiting,
    evidence: publishMutationRecord(
      state.evidence,
      snapshot,
      mutationRunId,
      signing.resume.tag === "unconfirmed" ? "retry" : "initial"
    ),
    activeHandoffRunId: mutationRunId
  };
}

export function recordJobCreatePortFailureRuntime<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  awaiting: JobCreateAwaitingWorkflow,
  mutationRunId: number,
  snapshot: Snapshot,
  message: string
): JobCreateRuntimeState<Snapshot> {
  if (
    state.workflow !== awaiting ||
    state.activeHandoffRunId !== mutationRunId
  ) return state;
  const workflow = recordJobCreatePortFailure(awaiting, message);
  return {
    workflow,
    evidence: publishMutationRecord(
      state.evidence,
      snapshot,
      mutationRunId,
      awaiting.resume.tag === "unconfirmed" ? "retry" : "initial"
    )
  };
}

export function recordJobCreateSettled<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  awaiting: JobCreateAwaitingWorkflow,
  outcome: JobCreateSettledWorkflow,
  mutationRunId: number,
  snapshot: Snapshot
): JobCreateRuntimeState<Snapshot> {
  if (
    state.workflow !== awaiting ||
    state.activeHandoffRunId !== mutationRunId ||
    !samePreparedJobCreateAttempt(awaiting.attempt, outcome.attempt) ||
    (awaiting.resume.tag === "unconfirmed" && outcome.tag === "rejected")
  ) return state;
  const publication = outcome.tag === "unconfirmed"
    ? awaiting.resume.tag === "unconfirmed"
      ? "retry"
      : "initial"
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

export function stopWaitingForJobCreateRuntime<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  awaiting: JobCreateAwaitingWorkflow,
  stopped: JobCreateUnconfirmedWorkflow,
  revise: (snapshot: Snapshot) => Snapshot
): JobCreateRuntimeState<Snapshot> {
  const mutationRunId = state.activeHandoffRunId;
  if (
    state.workflow !== awaiting ||
    mutationRunId === undefined ||
    !samePreparedJobCreateAttempt(awaiting.attempt, stopped.attempt)
  ) return state;
  const evidence = reviseMutationRecord(
    state.evidence,
    mutationRunId,
    revise
  );
  if (evidence === undefined) {
    throw new Error("Stopped Job-create handoff has no evidence record.");
  }
  return { workflow: stopped, evidence };
}

export function reviseJobCreateEvidence<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  mutationRunId: number,
  revise: (snapshot: Snapshot) => Snapshot
): JobCreateRuntimeState<Snapshot> {
  const evidence = reviseMutationRecord(
    state.evidence,
    mutationRunId,
    revise
  );
  return evidence === undefined || evidence === state.evidence
    ? state
    : { ...state, evidence };
}

export function resetJobCreateRuntimeForContext<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  reason: "credential-change" | "origin-change",
  createIdentity: () => JobCreateIdentity
): JobCreateRuntimeState<Snapshot> {
  const retainEvidence = jobCreateContextChangeRetainsEvidence(
    state.workflow,
    reason
  );
  const workflow = reason === "credential-change"
    ? resetJobCreateForCredentialChange(state.workflow, createIdentity)
    : resetJobCreateForOriginChange(state.workflow, createIdentity);
  return retainEvidence
    ? transitionJobCreatePreservingEvidence(state, workflow)
    : { workflow: requireInactiveWorkflow(workflow) };
}

export function jobCreateContextChangeRetainsEvidence(
  workflow: JobCreateWorkflow,
  reason: "credential-change" | "origin-change"
): boolean {
  if (
    workflow.tag === "unconfirmed" ||
    workflow.tag === "not-tracked" ||
    workflow.tag === "collision"
  ) return true;
  return reason === "origin-change" &&
    (workflow.tag === "awaiting-confirmation" ||
      (workflow.tag === "signing" &&
        workflow.resume.tag === "unconfirmed"));
}

export function reconcileJobCreateObservation<Snapshot>(
  state: JobCreateRuntimeState<Snapshot>,
  attempt: PreparedJobCreateAttempt,
  outcome: JobCreateWorkflow
): JobCreateRuntimeState<Snapshot> {
  if (
    (outcome.tag !== "observed" && outcome.tag !== "collision") ||
    !jobCreateOwnsRecoveryAttempt(state.workflow, attempt) ||
    !samePreparedJobCreateAttempt(outcome.attempt, attempt)
  ) return state;
  const evidence = outcome.tag === "observed"
    ? unpinMutationRecord(state.evidence)
    : state.evidence;
  return evidence === undefined
    ? { workflow: outcome }
    : { workflow: outcome, evidence };
}

function requireInactiveWorkflow(
  workflow: JobCreateWorkflow
): InactiveWorkflow {
  if (workflow.tag === "awaiting-confirmation") {
    throw new Error(
      "Job-create awaiting-confirmation state requires an admitted request handoff."
    );
  }
  return workflow;
}
