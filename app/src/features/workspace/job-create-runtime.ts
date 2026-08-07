import type {
  JobCreateAwaitingWorkflow,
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

function samePreparedJobCreateAttempt(
  left: PreparedJobCreateAttempt,
  right: PreparedJobCreateAttempt
): boolean {
  return left.actorRef === right.actorRef &&
    left.projectRef === right.projectRef &&
    left.url === right.url &&
    left.body === right.body;
}

function transitionJobCreate(
  state: JobCreateWorkflow,
  workflow: JobCreateWorkflow
): JobCreateWorkflow {
  if (workflow === state) return state;
  return requireInactiveWorkflow(workflow);
}

export function startJobCreateSigningRuntime(
  state: JobCreateWorkflow,
  signing: JobCreateSigningWorkflow
): JobCreateWorkflow {
  const current = state;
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
  return admitted ? transitionJobCreate(state, signing) : state;
}

export function ensureJobCreateRuntimeIdentity(
  state: JobCreateWorkflow,
  createIdentity: () => JobCreateIdentity
): JobCreateWorkflow {
  const workflow = ensureJobCreateIdentity(state, createIdentity);
  return workflow === state ? state : requireInactiveWorkflow(workflow);
}

export function endJobCreateBeforeHandoff(
  state: JobCreateWorkflow,
  signing: JobCreateSigningWorkflow,
  outcome: JobCreateWorkflow
): JobCreateWorkflow {
  if (state !== signing) return state;
  const admitted =
    (signing.resume.tag === "editing" && outcome.tag === "editing") ||
    (signing.resume.tag === "rejected" && outcome.tag === "rejected") ||
    (signing.resume.tag === "unconfirmed" && outcome.tag === "unconfirmed");
  if (
    !admitted ||
    ((outcome.tag === "rejected" || outcome.tag === "unconfirmed") &&
      !samePreparedJobCreateAttempt(signing.attempt, outcome.attempt))
  ) return state;
  return outcome;
}

export function recordJobCreateHandoff(
  state: JobCreateWorkflow,
  signing: JobCreateSigningWorkflow,
  awaiting: JobCreateAwaitingWorkflow
): JobCreateWorkflow {
  if (
    state !== signing ||
    !samePreparedJobCreateAttempt(signing.attempt, awaiting.attempt) ||
    signing.resume !== awaiting.resume
  ) return state;
  return awaiting;
}

export function recordJobCreatePortFailureRuntime(
  state: JobCreateWorkflow,
  awaiting: JobCreateAwaitingWorkflow,
  outcome: JobCreateUnconfirmedWorkflow
): JobCreateWorkflow {
  if (
    state !== awaiting ||
    !samePreparedJobCreateAttempt(awaiting.attempt, outcome.attempt)
  ) return state;
  return outcome;
}

export function recordJobCreateSettled(
  state: JobCreateWorkflow,
  awaiting: JobCreateAwaitingWorkflow,
  outcome: JobCreateSettledWorkflow
): JobCreateWorkflow {
  if (
    state !== awaiting ||
    !samePreparedJobCreateAttempt(awaiting.attempt, outcome.attempt) ||
    (awaiting.resume.tag === "unconfirmed" && outcome.tag === "rejected")
  ) return state;
  return outcome;
}

export function stopWaitingForJobCreateRuntime(
  state: JobCreateWorkflow,
  awaiting: JobCreateAwaitingWorkflow,
  stopped: JobCreateUnconfirmedWorkflow
): JobCreateWorkflow {
  if (
    state !== awaiting ||
    !samePreparedJobCreateAttempt(awaiting.attempt, stopped.attempt)
  ) return state;
  return stopped;
}

export function resetJobCreateRuntimeForContext(
  state: JobCreateWorkflow,
  reason: "credential-change" | "origin-change",
  createIdentity: () => JobCreateIdentity
): JobCreateWorkflow {
  const workflow = reason === "credential-change"
    ? resetJobCreateForCredentialChange(state, createIdentity)
    : resetJobCreateForOriginChange(state, createIdentity);
  return requireInactiveWorkflow(workflow);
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
