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
  resetJobCreateForCredentialChange,
  resetJobCreateForOriginChange,
  sameJobCreateDraft
} from "./job-create-workflow";
type InactiveWorkflow = Exclude<JobCreateWorkflow, JobCreateAwaitingWorkflow>;

export type JobCreateRuntimeState = Readonly<
  | {
      workflow: JobCreateAwaitingWorkflow;
      activeHandoffRunId: number;
    }
  | {
      workflow: InactiveWorkflow;
      activeHandoffRunId?: never;
    }
>;

export function createJobCreateRuntime(
  workflow: JobCreateEditingWorkflow
): JobCreateRuntimeState {
  return { workflow };
}

function transitionJobCreate(
  state: JobCreateRuntimeState,
  workflow: JobCreateWorkflow
): JobCreateRuntimeState {
  if (workflow === state.workflow) return state;
  return { workflow: requireInactiveWorkflow(workflow) };
}

export function replaceJobCreateRuntime(
  workflow: JobCreateEditingWorkflow
): JobCreateRuntimeState {
  return { workflow };
}

export function startJobCreateSigningRuntime(
  state: JobCreateRuntimeState,
  signing: JobCreateSigningWorkflow
): JobCreateRuntimeState {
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
    ? transitionJobCreate(state, signing)
    : state;
}

export function ensureJobCreateRuntimeIdentity(
  state: JobCreateRuntimeState,
  createIdentity: () => JobCreateIdentity
): JobCreateRuntimeState {
  const workflow = ensureJobCreateIdentity(state.workflow, createIdentity);
  return workflow === state.workflow
    ? state
    : { workflow: requireInactiveWorkflow(workflow) };
}

export function endJobCreateBeforeHandoff(
  state: JobCreateRuntimeState,
  signing: JobCreateSigningWorkflow,
  outcome: JobCreateWorkflow
): JobCreateRuntimeState {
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
  return { workflow: outcome };
}

export function changeJobCreateTrackingRuntime(
  state: JobCreateRuntimeState,
  outcome: JobCreateWorkflow
): JobCreateRuntimeState {
  const current = state.workflow;
  const admitted =
    ((current.tag === "unconfirmed" && outcome.tag === "not-tracked") ||
      (current.tag === "not-tracked" && outcome.tag === "unconfirmed")) &&
    samePreparedJobCreateAttempt(current.attempt, outcome.attempt);
  return admitted
    ? transitionJobCreate(state, outcome)
    : state;
}

export function recordJobCreateHandoff(
  state: JobCreateRuntimeState,
  signing: JobCreateSigningWorkflow,
  awaiting: JobCreateAwaitingWorkflow,
  mutationRunId: number
): JobCreateRuntimeState {
  if (
    state.workflow !== signing ||
    !samePreparedJobCreateAttempt(signing.attempt, awaiting.attempt) ||
    signing.resume !== awaiting.resume
  ) return state;
  return {
    workflow: awaiting,
    activeHandoffRunId: mutationRunId
  };
}

export function recordJobCreatePortFailureRuntime(
  state: JobCreateRuntimeState,
  awaiting: JobCreateAwaitingWorkflow,
  outcome: JobCreateUnconfirmedWorkflow,
  mutationRunId: number
): JobCreateRuntimeState {
  if (
    state.workflow !== awaiting ||
    state.activeHandoffRunId !== mutationRunId ||
    !samePreparedJobCreateAttempt(awaiting.attempt, outcome.attempt)
  ) return state;
  return { workflow: outcome };
}

export function recordJobCreateSettled(
  state: JobCreateRuntimeState,
  awaiting: JobCreateAwaitingWorkflow,
  outcome: JobCreateSettledWorkflow,
  mutationRunId: number
): JobCreateRuntimeState {
  if (
    state.workflow !== awaiting ||
    state.activeHandoffRunId !== mutationRunId ||
    !samePreparedJobCreateAttempt(awaiting.attempt, outcome.attempt) ||
    (awaiting.resume.tag === "unconfirmed" && outcome.tag === "rejected")
  ) return state;
  return { workflow: outcome };
}

export function stopWaitingForJobCreateRuntime(
  state: JobCreateRuntimeState,
  awaiting: JobCreateAwaitingWorkflow,
  stopped: JobCreateUnconfirmedWorkflow
): JobCreateRuntimeState {
  const mutationRunId = state.activeHandoffRunId;
  if (
    state.workflow !== awaiting ||
    mutationRunId === undefined ||
    !samePreparedJobCreateAttempt(awaiting.attempt, stopped.attempt)
  ) return state;
  return { workflow: stopped };
}

export function resetJobCreateRuntimeForContext(
  state: JobCreateRuntimeState,
  reason: "credential-change" | "origin-change",
  createIdentity: () => JobCreateIdentity
): JobCreateRuntimeState {
  const workflow = reason === "credential-change"
    ? resetJobCreateForCredentialChange(state.workflow, createIdentity)
    : resetJobCreateForOriginChange(state.workflow, createIdentity);
  return { workflow: requireInactiveWorkflow(workflow) };
}

export function reconcileJobCreateObservation(
  state: JobCreateRuntimeState,
  attempt: PreparedJobCreateAttempt,
  outcome: JobCreateWorkflow
): JobCreateRuntimeState {
  if (
    (outcome.tag !== "observed" && outcome.tag !== "collision") ||
    !jobCreateOwnsRecoveryAttempt(state.workflow, attempt) ||
    !samePreparedJobCreateAttempt(outcome.attempt, attempt)
  ) return state;
  return { workflow: outcome };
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
