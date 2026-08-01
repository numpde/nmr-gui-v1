import type { JobCreateResult } from "../../api/job-create";
import type { JobReadSuccess } from "../../api/job-read";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  admitJobCreateObservation,
  jobCreateObservationDecision,
  jobCreateOwnsRecoveryAttempt,
  jobCreateObservationFromFailure,
  type JobCreateObservationDecision,
  type JobCreateObservationState
} from "./job-create-observation";
import {
  changeJobCreateTrackingRuntime,
  endJobCreateBeforeHandoff,
  ensureJobCreateRuntimeIdentity,
  recordJobCreateHandoff,
  recordJobCreatePortFailureRuntime,
  recordJobCreateSettled,
  reconcileJobCreateObservation,
  resetJobCreateRuntimeForContext,
  startJobCreateSigningRuntime,
  stopWaitingForJobCreateRuntime
} from "./job-create-runtime";
import {
  createJobCreateWorkflow,
  editJobCreateDraft,
  jobCreateRetryDecision,
  markJobCreateAwaitingConfirmation,
  observeJobCreateFromRead,
  recordJobCreatePortFailure,
  recordJobCreatePreparationFailure,
  recordJobCreateResult,
  resumeTrackingJobCreate,
  startDifferentJobCreate,
  startNewJobCreate,
  stopTrackingJobCreate,
  stopWaitingForJobCreate,
  type JobCreateDraftPatch,
  type JobCreateIdentity,
  type JobCreateRetryDecision,
  type JobCreateSettledWorkflow,
  type JobCreateUnconfirmedWorkflow,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt
} from "./job-create-workflow";

export type JobCreateControllerState = Readonly<{
  workflow: JobCreateWorkflow;
  observation: JobCreateObservationState;
}>;

type Signing = Extract<JobCreateWorkflow, { tag: "signing" }>;
type Awaiting = Extract<
  JobCreateWorkflow,
  { tag: "awaiting-confirmation" }
>;
type RunningObservation = Extract<
  JobCreateObservationState,
  { status: "running" }
>;
type ReadyObservation = Extract<
  JobCreateObservationDecision,
  { status: "ready" }
>;

export type JobCreateController =
  PublishedStateController<JobCreateControllerState> & Readonly<{
    ensureIdentity: (
      createIdentity: () => JobCreateIdentity
    ) => JobCreateWorkflow | undefined;
    editDraft: (
      patch: JobCreateDraftPatch,
      createIdentity: () => JobCreateIdentity
    ) => JobCreateWorkflow | undefined;
    recordPreparationFailure: (message: string) => JobCreateWorkflow | undefined;
    startSigning: (signing: Signing) => Signing | undefined;
    endBeforeHandoff: (
      signing: Signing,
      outcome: JobCreateWorkflow
    ) => JobCreateWorkflow | undefined;
    recordHandoff: (signing: Signing) => Awaiting | undefined;
    recordPortFailure: (
      awaiting: Awaiting,
      message: string
    ) => JobCreateUnconfirmedWorkflow | undefined;
    recordSettled: (
      awaiting: Awaiting,
      result: JobCreateResult
    ) => JobCreateSettledWorkflow | undefined;
    stopWaiting: (awaiting: Awaiting) => JobCreateUnconfirmedWorkflow | undefined;
    stopTracking: (candidate: JobCreateWorkflow) => JobCreateWorkflow | undefined;
    resumeTracking: (candidate: JobCreateWorkflow) => JobCreateWorkflow | undefined;
    startNew: (
      candidate: JobCreateWorkflow,
      identity: JobCreateIdentity
    ) => JobCreateWorkflow | undefined;
    startDifferent: (
      candidate: JobCreateWorkflow,
      identity: JobCreateIdentity
    ) => JobCreateWorkflow | undefined;
    resetForContext: (
      reason: "credential-change" | "origin-change",
      createIdentity: () => JobCreateIdentity
    ) => JobCreateControllerState;
    retryDecision: (context: Parameters<typeof jobCreateRetryDecision>[1]) =>
      JobCreateRetryDecision;
    observationDecision: (
      context: Parameters<typeof jobCreateObservationDecision>[1]
    ) => JobCreateObservationDecision;
    ownsRecoveryAttempt: (attempt: PreparedJobCreateAttempt) => boolean;
    beginObservation: (decision: ReadyObservation) => RunningObservation | undefined;
    recordObservationFailure: (
      running: RunningObservation,
      failure: Readonly<{ httpStatus?: number; message: string }>
    ) => JobCreateObservationState | undefined;
    recordObservationSuccess: (
      running: RunningObservation,
      response: JobReadSuccess
    ) => JobCreateWorkflow | undefined;
    cancelObservation: () => JobCreateControllerState;
  }>;

const initialState: JobCreateControllerState = {
  workflow: createJobCreateWorkflow({
    identity: null,
    analysisKindRef: null,
    description: "",
    specification: ""
  }),
  observation: { status: "idle" }
};

export function createJobCreateController(
  initial: JobCreateControllerState = initialState
): JobCreateController {
  const state = createPublishedStateController(initial);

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
    return result;
  };

  const withWorkflow = (
    current: JobCreateControllerState,
    workflow: JobCreateWorkflow,
    observation = current.observation
  ): JobCreateControllerState => ({
    workflow,
    observation: admitJobCreateObservation(workflow, observation)
  });

  const ensureIdentity = (createIdentity: () => JobCreateIdentity) =>
    revise<JobCreateWorkflow>((current) => {
      const workflow = ensureJobCreateRuntimeIdentity(
        current.workflow,
        createIdentity
      );
      return workflow === current.workflow
        ? { state: current, result: workflow }
        : { state: withWorkflow(current, workflow), result: workflow };
    });

  const editDraft = (
    patch: JobCreateDraftPatch,
    createIdentity: () => JobCreateIdentity
  ) => revise<JobCreateWorkflow>((current) => {
    const workflow = editJobCreateDraft(current.workflow, patch, createIdentity);
    return { state: withWorkflow(current, workflow), result: workflow };
  });

  const recordPreparationFailure = (message: string) =>
    revise<JobCreateWorkflow>((current) => {
      const workflow = recordJobCreatePreparationFailure(
        current.workflow,
        message
      );
      return { state: withWorkflow(current, workflow), result: workflow };
    });

  const startSigning = (signing: Signing) =>
    revise<Signing>((current) => {
      const workflow = startJobCreateSigningRuntime(current.workflow, signing);
      return workflow === signing
        ? { state: withWorkflow(current, workflow), result: signing }
        : { state: current };
    });

  const endBeforeHandoff = (signing: Signing, outcome: JobCreateWorkflow) =>
    revise<JobCreateWorkflow>((current) => {
      const workflow = endJobCreateBeforeHandoff(
        current.workflow,
        signing,
        outcome
      );
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: workflow };
    });

  const recordHandoff = (signing: Signing) =>
    revise<Awaiting>((current) => {
      const awaiting = markJobCreateAwaitingConfirmation(signing);
      const workflow = recordJobCreateHandoff(
        current.workflow,
        signing,
        awaiting
      );
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: awaiting };
    });

  const recordPortFailure = (awaiting: Awaiting, message: string) =>
    revise<JobCreateUnconfirmedWorkflow>((current) => {
      const outcome = recordJobCreatePortFailure(awaiting, message);
      const workflow = recordJobCreatePortFailureRuntime(
        current.workflow,
        awaiting,
        outcome
      );
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: outcome };
    });

  const recordSettled = (awaiting: Awaiting, result: JobCreateResult) =>
    revise<JobCreateSettledWorkflow>((current) => {
      const outcome = recordJobCreateResult(awaiting, result);
      const workflow = recordJobCreateSettled(
        current.workflow,
        awaiting,
        outcome
      );
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: outcome };
    });

  const stopWaiting = (awaiting: Awaiting) =>
    revise<JobCreateUnconfirmedWorkflow>((current) => {
      const outcome = stopWaitingForJobCreate(awaiting);
      const workflow = stopWaitingForJobCreateRuntime(
        current.workflow,
        awaiting,
        outcome
      );
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: outcome };
    });

  const stopTracking = (candidate: JobCreateWorkflow) =>
    revise<JobCreateWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const workflow = changeJobCreateTrackingRuntime(
        current.workflow,
        stopTrackingJobCreate(candidate)
      );
      return workflow === current.workflow
        ? { state: current }
        : {
            state: withWorkflow(current, workflow, { status: "idle" }),
            result: workflow
          };
    });

  const resumeTracking = (candidate: JobCreateWorkflow) =>
    revise<JobCreateWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const workflow = changeJobCreateTrackingRuntime(
        current.workflow,
        resumeTrackingJobCreate(candidate)
      );
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: workflow };
    });

  const startNew = (candidate: JobCreateWorkflow, identity: JobCreateIdentity) =>
    revise<JobCreateWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const workflow = startNewJobCreate(candidate, identity);
      return { state: withWorkflow(current, workflow), result: workflow };
    });

  const startDifferent = (
    candidate: JobCreateWorkflow,
    identity: JobCreateIdentity
  ) => revise<JobCreateWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const workflow = startDifferentJobCreate(candidate, identity);
    return { state: withWorkflow(current, workflow), result: workflow };
  });

  const resetForContext = (
    reason: "credential-change" | "origin-change",
    createIdentity: () => JobCreateIdentity
  ) => {
    return state.revise((current) => {
      const workflow = resetJobCreateRuntimeForContext(
        current.workflow,
        reason,
        createIdentity
      );
      return { workflow, observation: { status: "idle" } };
    });
  };

  const retryDecision = (context: Parameters<typeof jobCreateRetryDecision>[1]) =>
    jobCreateRetryDecision(state.read().workflow, context);

  const observationDecision = (
    context: Parameters<typeof jobCreateObservationDecision>[1]
  ) => jobCreateObservationDecision(state.read().workflow, context);

  const ownsRecoveryAttempt = (attempt: PreparedJobCreateAttempt) =>
    jobCreateOwnsRecoveryAttempt(state.read().workflow, attempt);

  const beginObservation = (decision: ReadyObservation) =>
    revise<RunningObservation>((current) => {
      if (
        !jobCreateOwnsRecoveryAttempt(current.workflow, decision.attempt) ||
        current.observation.status === "running"
      ) return { state: current };
      const observation: RunningObservation = {
        status: "running",
        attempt: decision.attempt
      };
      return {
        state: withWorkflow(current, current.workflow, observation),
        result: observation
      };
    });

  const recordObservationFailure = (
    running: RunningObservation,
    failure: Readonly<{ httpStatus?: number; message: string }>
  ) => revise<JobCreateObservationState>((current) => {
    if (current.observation !== running) return { state: current };
    const observation = jobCreateObservationFromFailure(
      running.attempt,
      failure
    );
    return {
      state: withWorkflow(current, current.workflow, observation),
      result: observation
    };
  });

  const recordObservationSuccess = (
    running: RunningObservation,
    response: JobReadSuccess
  ) => revise<JobCreateWorkflow>((current) => {
    if (current.observation !== running) return { state: current };
    const observed = observeJobCreateFromRead(current.workflow, response);
    const workflow = reconcileJobCreateObservation(
      current.workflow,
      running.attempt,
      observed
    );
    return {
      state: withWorkflow(current, workflow, { status: "idle" }),
      result: workflow
    };
  });

  const cancelObservation = () =>
    state.revise((current) => current.observation.status === "idle"
      ? current
      : withWorkflow(current, current.workflow, { status: "idle" }));

  return Object.freeze({
    ...state,
    ensureIdentity,
    editDraft,
    recordPreparationFailure,
    startSigning,
    endBeforeHandoff,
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
    ownsRecoveryAttempt,
    beginObservation,
    recordObservationFailure,
    recordObservationSuccess,
    cancelObservation
  });
}
