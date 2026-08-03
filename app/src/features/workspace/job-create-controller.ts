import type { JobCreateResult } from "../../api/job-create";
import type { JobReadSuccess } from "../../api/job-read";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  admitJobCreateObservation,
  jobCreateObservationDecision,
  jobCreateObservationFromFailure,
  jobCreateRecoveryAttempt,
  samePreparedJobCreateAttempt,
  type JobCreateObservationDecision,
  type JobCreateObservationState
} from "./job-create-observation";
import {
  beginJobCreateSigning,
  editJobCreateDraft,
  ensureJobCreateIdentity,
  jobCreateDraft,
  jobCreateAttemptOrigin,
  jobCreateRetryDecision,
  markJobCreateAwaitingConfirmation,
  observeJobCreateFromRead,
  recordJobCreatePortFailure,
  recordJobCreatePreparationFailure,
  recordJobCreatePreHandoffFailure,
  recordJobCreateResult,
  resumeTrackingJobCreate,
  sameJobCreateDraft,
  startDifferentJobCreate,
  startNewJobCreate,
  stopTrackingJobCreate,
  stopWaitingForJobCreate,
  retryJobCreateUnchanged,
  type JobCreateDraft,
  type JobCreateIdentity,
  type JobCreateRetryDecision,
  type JobCreateSettledWorkflow,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt,
  type JobCreateEditingWorkflow,
  type JobCreateSigningWorkflow,
  type JobCreateAwaitingWorkflow,
  type JobCreateUnconfirmedWorkflow
} from "./job-create-workflow";
import {
  changeJobCreateTrackingRuntime,
  endJobCreateBeforeHandoff,
  recordJobCreateHandoff,
  recordJobCreatePortFailureRuntime,
  recordJobCreateSettled,
  reconcileJobCreateObservation,
  resetJobCreateRuntimeForContext,
  stopWaitingForJobCreateRuntime
} from "./job-create-runtime";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { PrincipalRef } from "../../api/principal-ref";

export type JobCreateControllerState = Readonly<{
  workflow: JobCreateWorkflow;
  observation: JobCreateObservationState;
}>;

export type JobCreateUserEditCandidate = Extract<
  JobCreateWorkflow,
  { tag: "editing" | "rejected" }
>;
export type JobCreateScopeEditCandidate = Extract<
  JobCreateWorkflow,
  { tag: "editing" | "rejected" | "committed" | "observed" }
>;
export type JobCreateRetryCandidate = Extract<
  JobCreateWorkflow,
  { tag: "rejected" | "unconfirmed" }
>;
export type JobCreateStopTrackingCandidate = Extract<
  JobCreateWorkflow,
  { tag: "unconfirmed" }
>;
export type JobCreateResumeTrackingCandidate = Extract<
  JobCreateWorkflow,
  { tag: "not-tracked" }
>;
export type JobCreateStartNewCandidate = Extract<
  JobCreateWorkflow,
  { tag: "committed" | "observed" }
>;
export type JobCreateStartDifferentCandidate = Extract<
  JobCreateWorkflow,
  { tag: "not-tracked" | "collision" }
>;

type PublicStateController = Pick<
  PublishedStateController<JobCreateControllerState>,
  "read" | "subscribe"
>;
type RunningObservation = Extract<
  JobCreateObservationState,
  { status: "running" }
>;
type ReadyObservation = Extract<
  JobCreateObservationDecision,
  { status: "ready" }
>;

export type JobCreateController = PublicStateController & Readonly<{
  ensureIdentity: (
    candidate: JobCreateEditingWorkflow,
    createIdentity: () => JobCreateIdentity
  ) => JobCreateEditingWorkflow | undefined;
  editUserDraft: (
    candidate: JobCreateUserEditCandidate,
    patch: Partial<Pick<JobCreateDraft, "description" | "specification">>,
    createIdentity: () => JobCreateIdentity
  ) => JobCreateEditingWorkflow | undefined;
  setAnalysisKind: (
    candidate: JobCreateScopeEditCandidate,
    analysisKindRef: AnalysisKindRef | null,
    createIdentity: () => JobCreateIdentity
  ) => JobCreateEditingWorkflow | undefined;
  recordPreparationFailure: (
    candidate: JobCreateEditingWorkflow,
    message: string
  ) => JobCreateEditingWorkflow | undefined;
  beginSigning: (
    candidate: JobCreateEditingWorkflow,
    attempt: PreparedJobCreateAttempt
  ) => JobCreateSigningWorkflow | undefined;
  beginRetry: (
    candidate: JobCreateRetryCandidate,
    context: Readonly<{
      apiOrigin: string;
      actorRef: PrincipalRef | null;
      credentialImportOpen: boolean;
    }>
  ) => JobCreateSigningWorkflow | undefined;
  recordSigningFailure: (
    candidate: JobCreateSigningWorkflow,
    message: string
  ) => JobCreateWorkflow | undefined;
  recordHandoff: (candidate: JobCreateSigningWorkflow) =>
    JobCreateAwaitingWorkflow | undefined;
  recordPortFailure: (
    candidate: JobCreateAwaitingWorkflow,
    message: string
  ) => JobCreateUnconfirmedWorkflow | undefined;
  recordSettled: (
    candidate: JobCreateAwaitingWorkflow,
    result: JobCreateResult
  ) => JobCreateSettledWorkflow | undefined;
  stopWaiting: (candidate: JobCreateAwaitingWorkflow) =>
    JobCreateUnconfirmedWorkflow | undefined;
  stopTracking: (candidate: JobCreateStopTrackingCandidate) =>
    JobCreateResumeTrackingCandidate | undefined;
  resumeTracking: (
    candidate: JobCreateResumeTrackingCandidate,
    context: Readonly<{
      apiOrigin: string;
      actorRef: PrincipalRef | null;
      credentialImportOpen: boolean;
    }>
  ) => JobCreateStopTrackingCandidate | undefined;
  startNew: (
    candidate: JobCreateStartNewCandidate,
    identity: JobCreateIdentity
  ) => JobCreateEditingWorkflow | undefined;
  startDifferent: (
    candidate: JobCreateStartDifferentCandidate,
    identity: JobCreateIdentity
  ) => JobCreateEditingWorkflow | undefined;
  resetForContext: (
    reason: "credential-change" | "origin-change",
    createIdentity: () => JobCreateIdentity
  ) => JobCreateControllerState;
  retryDecision: (context: Parameters<typeof jobCreateRetryDecision>[1]) =>
    JobCreateRetryDecision;
  observationDecision: (
    context: Parameters<typeof jobCreateObservationDecision>[1]
  ) => JobCreateObservationDecision;
  beginObservation: (
    candidate: ReadyObservation,
    context: Parameters<typeof jobCreateObservationDecision>[1]
  ) => RunningObservation | undefined;
  ownsObservation: (candidate: RunningObservation) => boolean;
  recordObservationFailure: (
    candidate: RunningObservation,
    failure: Readonly<{ httpStatus?: number; message: string }>
  ) => JobCreateObservationState | undefined;
  recordObservationSuccess: (
    candidate: RunningObservation,
    response: JobReadSuccess
  ) => JobCreateWorkflow | undefined;
}>;

const initialState: JobCreateControllerState = {
  workflow: {
    tag: "editing",
    draft: {
      identity: null,
      analysisKindRef: null,
      description: "",
      specification: ""
    }
  },
  observation: { status: "idle" }
};

function freezeIdentity(identity: JobCreateIdentity): JobCreateIdentity {
  return Object.freeze({ ...identity });
}

function freezeAttempt(attempt: PreparedJobCreateAttempt): PreparedJobCreateAttempt {
  return Object.freeze({
    ...attempt,
    draft: Object.freeze({
      ...attempt.draft,
      identity: freezeIdentity(attempt.draft.identity)
    })
  });
}

function freezeWorkflow(workflow: JobCreateWorkflow): JobCreateWorkflow {
  if (workflow.tag === "editing") {
    return Object.freeze({
      ...workflow,
      draft: Object.freeze({
        ...workflow.draft,
        ...(workflow.draft.identity === null
          ? {}
          : { identity: freezeIdentity(workflow.draft.identity) })
      })
    });
  }
  if (workflow.tag === "committed") {
    return Object.freeze({
      ...workflow,
      attempt: freezeAttempt(workflow.attempt),
      response: Object.freeze({ ...workflow.response })
    });
  }
  if (workflow.tag === "observed" || workflow.tag === "collision") {
    return Object.freeze({
      ...workflow,
      attempt: freezeAttempt(workflow.attempt),
      snapshot: Object.freeze({ ...workflow.snapshot })
    });
  }
  if (workflow.tag === "rejected") {
    return Object.freeze({
      ...workflow,
      attempt: freezeAttempt(workflow.attempt),
      rejection: Object.freeze({ ...workflow.rejection })
    });
  }
  if (workflow.tag === "unconfirmed" || workflow.tag === "not-tracked") {
    return Object.freeze({
      ...workflow,
      attempt: freezeAttempt(workflow.attempt),
      uncertainty: Object.freeze({ ...workflow.uncertainty })
    });
  }
  return Object.freeze({
    ...workflow,
    attempt: freezeAttempt(workflow.attempt),
    resume: Object.freeze({
      ...workflow.resume,
      ...(workflow.resume.tag === "rejected"
        ? { rejection: Object.freeze({ ...workflow.resume.rejection }) }
        : workflow.resume.tag === "unconfirmed"
          ? { uncertainty: Object.freeze({ ...workflow.resume.uncertainty }) }
          : {})
    })
  });
}

function freezeControllerState(
  workflow: JobCreateWorkflow,
  observation: JobCreateObservationState,
  previous?: JobCreateControllerState
): JobCreateControllerState {
  const frozenWorkflow =
    workflow === previous?.workflow
      ? previous.workflow
      : freezeWorkflow(workflow);

  if (observation.status === "idle") {
    const frozenObservation =
      observation === previous?.observation
        ? previous.observation
        : Object.freeze({ status: "idle" as const });
    return Object.freeze({ workflow: frozenWorkflow, observation: frozenObservation });
  }

  const recoveryAttempt = jobCreateRecoveryAttempt(frozenWorkflow);
  if (
    recoveryAttempt === undefined ||
    !samePreparedJobCreateAttempt(recoveryAttempt, observation.attempt)
  ) {
    throw new Error(
      "Job-create controller cannot publish observation outside its recovery workflow."
    );
  }

  const frozenObservation =
    observation === previous?.observation &&
    observation.attempt === recoveryAttempt
      ? previous.observation
      : Object.freeze({ ...observation, attempt: recoveryAttempt });
  return Object.freeze({ workflow: frozenWorkflow, observation: frozenObservation });
}

function rejectActiveInitialState(initial: JobCreateControllerState): void {
  if (
    initial.workflow.tag === "signing" ||
    initial.workflow.tag === "awaiting-confirmation"
  ) {
    throw new Error(
      `Job-create controller cannot start with active ${initial.workflow.tag} workflow.`
    );
  }
  if (initial.observation.status === "running") {
    throw new Error("Job-create controller cannot start with a running observation.");
  }
  if (initial.observation.status !== "idle") {
    const recoveryAttempt = jobCreateRecoveryAttempt(initial.workflow);
    if (
      (initial.workflow.tag !== "unconfirmed" && initial.workflow.tag !== "not-tracked") ||
      recoveryAttempt === undefined ||
      !samePreparedJobCreateAttempt(recoveryAttempt, initial.observation.attempt)
    ) {
      throw new Error("Job-create controller initial observation does not belong to its recovery workflow.");
    }
  }
}

export function createJobCreateController(
  initial: JobCreateControllerState = initialState
): JobCreateController {
  rejectActiveInitialState(initial);
  const state = createPublishedStateController(
    freezeControllerState(
      initial.workflow,
      admitJobCreateObservation(initial.workflow, initial.observation)
    )
  );

  const withWorkflow = (
    current: JobCreateControllerState,
    workflow: JobCreateWorkflow,
    observation = current.observation
  ): JobCreateControllerState =>
    freezeControllerState(
      workflow,
      admitJobCreateObservation(workflow, observation),
      current
    );

  const revise = <Result>(
    operation: (current: JobCreateControllerState) => Readonly<{
      state: JobCreateControllerState;
      result?: Result;
    }>
  ): Result | undefined => {
    let result: Result | undefined;
    state.revise((current) => {
      const next = operation(current);
      result = next.result;
      return next.state;
    });
    if (result !== undefined) {
      const published = state.read();
      if (typeof result === "object" && result !== null && "tag" in result) {
        result = published.workflow as Result;
      } else if (typeof result === "object" && result !== null && "status" in result) {
        result = published.observation as Result;
      }
    }
    return result;
  };

  const ensureIdentity = (
    candidate: JobCreateEditingWorkflow,
    createIdentity: () => JobCreateIdentity
  ) => revise<JobCreateEditingWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const workflow = ensureJobCreateIdentity(candidate, createIdentity);
    if (workflow.tag !== "editing") {
      throw new Error("Job-create identity admission produced a non-editing workflow.");
    }
    return workflow === candidate
      ? { state: current, result: candidate }
      : { state: withWorkflow(current, workflow), result: workflow };
  });

  const editUserDraft = (
    candidate: JobCreateUserEditCandidate,
    patch: Partial<Pick<JobCreateDraft, "description" | "specification">>,
    createIdentity: () => JobCreateIdentity
  ) => revise<JobCreateEditingWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const workflow = editJobCreateDraft(candidate, patch, createIdentity);
    return { state: withWorkflow(current, workflow), result: workflow };
  });

  const setAnalysisKind = (
    candidate: JobCreateScopeEditCandidate,
    analysisKindRef: AnalysisKindRef | null,
    createIdentity: () => JobCreateIdentity
  ) => revise<JobCreateEditingWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const workflow = editJobCreateDraft(
      candidate,
      { analysisKindRef },
      createIdentity
    );
    return { state: withWorkflow(current, workflow), result: workflow };
  });

  const recordPreparationFailure = (
    candidate: JobCreateEditingWorkflow,
    message: string
  ) => revise<JobCreateEditingWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const workflow = recordJobCreatePreparationFailure(candidate, message);
    return { state: withWorkflow(current, workflow), result: workflow };
  });

  const beginSigning = (
    candidate: JobCreateEditingWorkflow,
    attempt: PreparedJobCreateAttempt
  ) => revise<JobCreateSigningWorkflow>((current) => {
    if (current.workflow !== candidate || !sameJobCreateDraft(candidate.draft, attempt.draft)) {
      return { state: current };
    }
    const signing = beginJobCreateSigning(candidate, freezeAttempt(attempt));
    return { state: withWorkflow(current, signing, { status: "idle" }), result: signing };
  });

  const beginRetry = (
    candidate: JobCreateRetryCandidate,
    context: Readonly<{
      apiOrigin: string;
      actorRef: PrincipalRef | null;
      credentialImportOpen: boolean;
    }>
  ) => revise<JobCreateSigningWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const decision = jobCreateRetryDecision(candidate, context);
    if (decision.status !== "ready") return { state: current };
    const signing = retryJobCreateUnchanged(candidate);
    return { state: withWorkflow(current, signing, { status: "idle" }), result: signing };
  });

  const recordSigningFailure = (candidate: JobCreateSigningWorkflow, message: string) =>
    revise<JobCreateWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const outcome = recordJobCreatePreHandoffFailure(candidate, message);
      const workflow = endJobCreateBeforeHandoff(current.workflow, candidate, outcome);
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: workflow };
    });

  const recordHandoff = (candidate: JobCreateSigningWorkflow) =>
    revise<JobCreateAwaitingWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const awaiting = markJobCreateAwaitingConfirmation(candidate);
      const workflow = recordJobCreateHandoff(current.workflow, candidate, awaiting);
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: awaiting };
    });

  const recordPortFailure = (candidate: JobCreateAwaitingWorkflow, message: string) =>
    revise<JobCreateUnconfirmedWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const outcome = recordJobCreatePortFailure(candidate, message);
      const workflow = recordJobCreatePortFailureRuntime(current.workflow, candidate, outcome);
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: workflow as JobCreateUnconfirmedWorkflow };
    });

  const recordSettled = (candidate: JobCreateAwaitingWorkflow, result: JobCreateResult) =>
    revise<JobCreateSettledWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const outcome = recordJobCreateResult(candidate, result);
      const workflow = recordJobCreateSettled(current.workflow, candidate, outcome);
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: workflow as JobCreateSettledWorkflow };
    });

  const stopWaiting = (candidate: JobCreateAwaitingWorkflow) =>
    revise<JobCreateUnconfirmedWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const outcome = stopWaitingForJobCreate(candidate);
      const workflow = stopWaitingForJobCreateRuntime(current.workflow, candidate, outcome);
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: workflow as JobCreateUnconfirmedWorkflow };
    });

  const stopTracking = (candidate: JobCreateStopTrackingCandidate) =>
    revise<JobCreateResumeTrackingCandidate>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const workflow = changeJobCreateTrackingRuntime(candidate, stopTrackingJobCreate(candidate));
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow, { status: "idle" }), result: workflow as JobCreateResumeTrackingCandidate };
    });

  const resumeTracking = (
    candidate: JobCreateResumeTrackingCandidate,
    context: Readonly<{ apiOrigin: string; actorRef: PrincipalRef | null; credentialImportOpen: boolean }>
  ) => revise<JobCreateStopTrackingCandidate>((current) => {
    if (current.workflow !== candidate || context.credentialImportOpen ||
        jobCreateAttemptOrigin(candidate.attempt.url) !== context.apiOrigin ||
        candidate.attempt.actorRef !== context.actorRef) return { state: current };
    const workflow = changeJobCreateTrackingRuntime(candidate, resumeTrackingJobCreate(candidate));
    return workflow === current.workflow
      ? { state: current }
      : { state: withWorkflow(current, workflow), result: workflow as JobCreateStopTrackingCandidate };
  });

  const startNew = (candidate: JobCreateStartNewCandidate, identity: JobCreateIdentity) =>
    revise<JobCreateEditingWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const workflow = startNewJobCreate(candidate, freezeIdentity(identity));
      return { state: withWorkflow(current, workflow, { status: "idle" }), result: workflow };
    });

  const startDifferent = (candidate: JobCreateStartDifferentCandidate, identity: JobCreateIdentity) =>
    revise<JobCreateEditingWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const workflow = startDifferentJobCreate(candidate, freezeIdentity(identity));
      return { state: withWorkflow(current, workflow, { status: "idle" }), result: workflow };
    });

  const resetForContext = (
    reason: "credential-change" | "origin-change",
    createIdentity: () => JobCreateIdentity
  ) => {
    let result = state.read();
    state.revise((current) => {
      const workflow = resetJobCreateRuntimeForContext(
        current.workflow,
        reason,
        createIdentity
      );
      const unchangedEditing =
        workflow.tag === "editing" &&
        current.workflow.tag === "editing" &&
        sameJobCreateDraft(jobCreateDraft(workflow), jobCreateDraft(current.workflow));
      if ((workflow === current.workflow || unchangedEditing) && current.observation.status === "idle") {
        result = current;
        return current;
      }
      result = withWorkflow(current, workflow, { status: "idle" });
      return result;
    });
    return result;
  };

  const retryDecision = (context: Parameters<typeof jobCreateRetryDecision>[1]) =>
    jobCreateRetryDecision(state.read().workflow, context);
  const observationDecision = (context: Parameters<typeof jobCreateObservationDecision>[1]) =>
    jobCreateObservationDecision(state.read().workflow, context);

  const beginObservation = (
    candidate: ReadyObservation,
    context: Parameters<typeof jobCreateObservationDecision>[1]
  ) => revise<RunningObservation>((current) => {
    if (current.observation.status === "running") return { state: current };
    const decision = jobCreateObservationDecision(current.workflow, context);
    if (decision.status !== "ready" || decision.attempt !== candidate.attempt) {
      return { state: current };
    }
    const workflow = current.workflow;
    const attempt = jobCreateRecoveryAttempt(workflow);
    if (attempt === undefined) return { state: current };
    const observation = Object.freeze({ status: "running" as const, attempt });
    return {
      state: freezeControllerState(workflow, observation, current),
      result: observation
    };
  });

  const ownsObservation = (candidate: RunningObservation) => {
    const current = state.read();
    return current.observation === candidate &&
      jobCreateRecoveryAttempt(current.workflow) === candidate.attempt;
  };

  const recordObservationFailure = (
    candidate: RunningObservation,
    failure: Readonly<{ httpStatus?: number; message: string }>
  ) => revise<JobCreateObservationState>((current) => {
    if (current.observation !== candidate) return { state: current };
    const observation = jobCreateObservationFromFailure(candidate.attempt, failure);
    const next = observation;
    return { state: withWorkflow(current, current.workflow, next), result: next };
  });

  const recordObservationSuccess = (candidate: RunningObservation, response: JobReadSuccess) =>
    revise<JobCreateWorkflow>((current) => {
      if (current.observation !== candidate) return { state: current };
      const observed = observeJobCreateFromRead(current.workflow, response);
      const workflow = reconcileJobCreateObservation(current.workflow, candidate.attempt, observed);
      return { state: withWorkflow(current, workflow, { status: "idle" }), result: workflow };
    });

  return Object.freeze({
    read: state.read,
    subscribe: state.subscribe,
    ensureIdentity,
    editUserDraft,
    setAnalysisKind,
    recordPreparationFailure,
    beginSigning,
    beginRetry,
    recordSigningFailure,
    recordHandoff,
    recordPortFailure,
    recordSettled,
    stopWaiting,
    stopTracking,
    resumeTracking,
    startNew,
    startDifferent,
    resetForContext,
    retryDecision,
    observationDecision,
    beginObservation,
    ownsObservation,
    recordObservationFailure,
    recordObservationSuccess
  });
}
