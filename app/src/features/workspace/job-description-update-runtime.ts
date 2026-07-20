import {
  discardJobDescriptionUpdateRecovery,
  jobDescriptionUpdateHasTabLocalRecovery,
  resetJobDescriptionUpdateForContextChange,
  sameJobDescriptionUpdateAttempt,
  type JobDescriptionUpdateState
} from "./job-description-update-workflow";
import {
  publishMutationRecord,
  reviseMutationRecord,
  unpinMutationRecord,
  type MutationEvidenceRecord
} from "./mutation-evidence-ledger";

type Preparing = Extract<JobDescriptionUpdateState, { status: "preparing" }>;
type Running = Extract<JobDescriptionUpdateState, { status: "running" }>;
type NotTracked = Extract<JobDescriptionUpdateState, { status: "not-tracked" }>;
type BeforeHandoffOutcome = Extract<
  JobDescriptionUpdateState,
  { status: "invalid" | "unconfirmed" }
>;
type Settled = Extract<
  JobDescriptionUpdateState,
  { status: "saved" | "invalid" | "unconfirmed" }
>;
type Observable = Extract<
  JobDescriptionUpdateState,
  { status: "saved" | "unconfirmed" }
>;
type Observed = Extract<JobDescriptionUpdateState, { status: "observed" }>;
type Inactive = Exclude<JobDescriptionUpdateState, Running>;

export type JobDescriptionUpdateRuntimeState<Snapshot> = Readonly<
  | {
      workflow: Running;
      evidence: MutationEvidenceRecord<Snapshot>;
      activeHandoffRunId: number;
    }
  | {
      workflow: Inactive;
      evidence?: MutationEvidenceRecord<Snapshot>;
      activeHandoffRunId?: never;
    }
>;

export function createJobDescriptionUpdateRuntime<Snapshot>():
  JobDescriptionUpdateRuntimeState<Snapshot> {
  return { workflow: { status: "idle" } };
}

export function transitionJobDescriptionUpdateRuntime<Snapshot>(
  state: JobDescriptionUpdateRuntimeState<Snapshot>,
  workflow: JobDescriptionUpdateState
): JobDescriptionUpdateRuntimeState<Snapshot> {
  if (workflow === state.workflow) return state;
  if (state.workflow.status === "running") {
    throw new Error(
      "An active Job-description handoff must settle or reset through its admitted runtime transition."
    );
  }
  const inactive = requireInactiveWorkflow(workflow);
  return {
    workflow: inactive,
    ...(state.evidence === undefined ? {} : { evidence: state.evidence })
  };
}

export function endJobDescriptionUpdateBeforeHandoff<Snapshot>(
  state: JobDescriptionUpdateRuntimeState<Snapshot>,
  preparing: Preparing,
  outcome: BeforeHandoffOutcome
): JobDescriptionUpdateRuntimeState<Snapshot> {
  if (
    state.workflow !== preparing ||
    !outcomeMatchesPreparingAttempt(preparing, outcome)
  ) return state;
  return transitionJobDescriptionUpdateRuntime(state, outcome);
}

export function recordJobDescriptionUpdateHandoff<Snapshot>(
  state: JobDescriptionUpdateRuntimeState<Snapshot>,
  preparing: Preparing,
  running: Running,
  snapshot: Snapshot,
  mutationRunId: number
): JobDescriptionUpdateRuntimeState<Snapshot> {
  if (
    state.workflow !== preparing ||
    !sameJobDescriptionUpdateAttempt(preparing, running) ||
    preparing.retryAnchorMessage !== running.retryAnchorMessage
  ) return state;
  return {
    workflow: running,
    evidence: publishMutationRecord(
      state.evidence,
      snapshot,
      mutationRunId,
      preparing.retryAnchorMessage === undefined ? "initial" : "retry"
    ),
    activeHandoffRunId: mutationRunId
  };
}

export function recordJobDescriptionUpdateSettled<Snapshot>(
  state: JobDescriptionUpdateRuntimeState<Snapshot>,
  running: Running,
  outcome: Settled,
  snapshot: Snapshot,
  mutationRunId: number
): JobDescriptionUpdateRuntimeState<Snapshot> {
  if (
    state.workflow !== running ||
    state.activeHandoffRunId !== mutationRunId ||
    !outcomeMatchesRunningAttempt(running, outcome)
  ) return state;
  const inactive = requireInactiveWorkflow(outcome);
  const publication = outcome.status === "saved" ||
      (outcome.status === "invalid" && running.retryAnchorMessage === undefined)
    ? "resolved"
    : running.retryAnchorMessage === undefined ? "initial" : "retry";
  return {
    workflow: inactive,
    evidence: publishMutationRecord(
      state.evidence,
      snapshot,
      mutationRunId,
      publication
    )
  };
}

export function reviseJobDescriptionUpdateEvidence<Snapshot>(
  state: JobDescriptionUpdateRuntimeState<Snapshot>,
  mutationRunId: number,
  revise: (snapshot: Snapshot) => Snapshot
): JobDescriptionUpdateRuntimeState<Snapshot> {
  const evidence = reviseMutationRecord(
    state.evidence,
    mutationRunId,
    revise
  );
  return evidence === undefined || evidence === state.evidence
    ? state
    : { ...state, evidence };
}

export function resetJobDescriptionUpdateRuntimeForContext<Snapshot>(
  state: JobDescriptionUpdateRuntimeState<Snapshot>,
  reason: "credential-change" | "origin-change"
): JobDescriptionUpdateRuntimeState<Snapshot> {
  const workflow = requireInactiveWorkflow(
    resetJobDescriptionUpdateForContextChange(state.workflow, reason)
  );
  return jobDescriptionUpdateHasTabLocalRecovery(workflow)
    ? state.evidence === undefined
      ? { workflow }
      : { workflow, evidence: state.evidence }
    : { workflow };
}

export function reconcileJobDescriptionUpdateObservation<Snapshot>(
  state: JobDescriptionUpdateRuntimeState<Snapshot>,
  candidate: Observable,
  observed: Observable | Observed
): JobDescriptionUpdateRuntimeState<Snapshot> {
  if (state.workflow !== candidate || observed === candidate) return state;
  if (observed.status !== "observed" || observed.jobRef !== candidate.jobRef) {
    return state;
  }
  const evidence = unpinMutationRecord(state.evidence);
  return evidence === undefined
    ? { workflow: observed }
    : { workflow: observed, evidence };
}

export function discardJobDescriptionUpdateRecoveryRuntime<Snapshot>(
  state: JobDescriptionUpdateRuntimeState<Snapshot>,
  candidate: NotTracked
): JobDescriptionUpdateRuntimeState<Snapshot> {
  if (state.workflow !== candidate) return state;
  const evidence = unpinMutationRecord(state.evidence);
  const workflow = requireInactiveWorkflow(
    discardJobDescriptionUpdateRecovery(candidate)
  );
  return evidence === undefined
    ? { workflow }
    : { workflow, evidence };
}

function outcomeMatchesRunningAttempt(
  running: Running,
  outcome: Settled
): boolean {
  if (outcome.status === "saved") {
    return outcome.jobRef === running.jobRef &&
      outcome.description === running.description;
  }
  if (outcome.status === "invalid") {
    return running.retryAnchorMessage === undefined &&
      outcome.jobRef === running.jobRef;
  }
  return outcome.status === "unconfirmed" &&
    sameJobDescriptionUpdateAttempt(running, outcome);
}

function outcomeMatchesPreparingAttempt(
  preparing: Preparing,
  outcome: BeforeHandoffOutcome
): boolean {
  if (outcome.status === "invalid") {
    return preparing.retryAnchorMessage === undefined &&
      outcome.jobRef === preparing.jobRef;
  }
  return preparing.retryAnchorMessage !== undefined &&
    sameJobDescriptionUpdateAttempt(preparing, outcome);
}

function requireInactiveWorkflow(
  workflow: JobDescriptionUpdateState
): Inactive {
  if (workflow.status === "running") {
    throw new Error(
      "Job-description running state requires an admitted request handoff."
    );
  }
  return workflow;
}
