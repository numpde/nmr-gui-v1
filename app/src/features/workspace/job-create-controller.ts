import type { JobCreateResult } from "../../api/job-create";
import {
  createPublishedStateController,
  type PublishedStateController
} from "../../ui/published-state-controller";
import {
  beginJobCreateSigning,
  discardJobCreateDraft,
  deriveJobCreateDraft,
  editJobCreateDraft,
  ensureJobCreateIdentity,
  jobCreateDraft,
  jobCreateAnalysisKindSelection,
  jobCreateSelectionAuthority,
  jobCreateRetryDecision,
  markJobCreateAwaitingConfirmation,
  recordJobCreatePortFailure,
  recordJobCreatePreparationFailure,
  recordJobCreatePreHandoffFailure,
  recordJobCreateResult,
  sameJobCreateDraft,
  startNewJobCreate,
  stopWaitingForJobCreate,
  retryJobCreateUnchanged,
  type JobCreateDraft,
  type JobCreateDiscardCandidate,
  type JobCreateDraftSource,
  type JobCreateDerivationCandidate,
  type JobCreateEditingIssue,
  type JobCreateIdentity,
  type JobCreateRetryDecision,
  type JobCreateSettledWorkflow,
  type JobCreateWorkflow,
  type PreparedJobCreateAttempt,
  type JobCreateEditingWorkflow,
  type JobCreateScopeEditCandidate,
  type JobCreateSigningWorkflow,
  type JobCreateAwaitingWorkflow,
  type JobCreateCommittedWorkflow,
  type JobCreateUnconfirmedWorkflow
} from "./job-create-workflow";
import {
  endJobCreateBeforeHandoff,
  recordJobCreateHandoff,
  recordJobCreatePortFailureRuntime,
  recordJobCreateSettled,
  resetJobCreateRuntimeForContext,
  stopWaitingForJobCreateRuntime
} from "./job-create-runtime";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { PrincipalRef } from "../../api/principal-ref";

export type JobCreateControllerState = Readonly<{
  workflow: JobCreateWorkflow;
}>;

export type JobCreateUserEditCandidate = Extract<
  JobCreateWorkflow,
  { tag: "editing" | "rejected" }
>;
export type JobCreateRetryCandidate = Extract<
  JobCreateWorkflow,
  { tag: "rejected" | "unconfirmed" }
>;
export type JobCreateStartNewCandidate = Extract<
  JobCreateWorkflow,
  { tag: "committed" }
>;

type PublicStateController = Pick<
  PublishedStateController<JobCreateControllerState>,
  "read" | "subscribe"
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
    issue: JobCreateEditingIssue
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
      credentialImportRunning: boolean;
    }>
  ) => JobCreateSigningWorkflow | undefined;
  recordSigningFailure: (
    candidate: JobCreateSigningWorkflow,
    message: string
  ) => JobCreateWorkflow | undefined;
  recordHandoff: (
    candidate: JobCreateSigningWorkflow
  ) => JobCreateAwaitingWorkflow | undefined;
  recordPortFailure: (
    candidate: JobCreateAwaitingWorkflow,
    message: string
  ) => JobCreateUnconfirmedWorkflow | undefined;
  recordSettled: (
    candidate: JobCreateAwaitingWorkflow,
    result: JobCreateResult
  ) => JobCreateSettledWorkflow | undefined;
  beginCommittedRead: (
    candidate: JobCreateCommittedWorkflow
  ) => JobCreateCommittedWorkflow | undefined;
  recordCommittedReadFailure: (
    candidate: JobCreateCommittedWorkflow,
    message: string
  ) => JobCreateCommittedWorkflow | undefined;
  recordCommittedReadSuccess: (
    candidate: JobCreateCommittedWorkflow
  ) => JobCreateCommittedWorkflow | undefined;
  stopWaiting: (
    candidate: JobCreateAwaitingWorkflow
  ) => JobCreateUnconfirmedWorkflow | undefined;
  startNew: (
    candidate: JobCreateStartNewCandidate,
    identity: JobCreateIdentity
  ) => JobCreateEditingWorkflow | undefined;
  deriveDraft: (
    candidate: JobCreateDerivationCandidate,
    source: JobCreateDraftSource,
    identity: JobCreateIdentity
  ) => JobCreateEditingWorkflow | undefined;
  discardDraft: (
    candidate: JobCreateDiscardCandidate,
    identity: JobCreateIdentity
  ) => JobCreateEditingWorkflow | undefined;
  resetForContext: (
    reason: "credential-change" | "origin-change",
    createIdentity: () => JobCreateIdentity,
    options?: Readonly<{ discardUserDraft: boolean }>
  ) => JobCreateControllerState;
  retryDecision: (
    context: Parameters<typeof jobCreateRetryDecision>[1]
  ) => JobCreateRetryDecision;
}>;

const initialState: JobCreateControllerState = {
  workflow: {
    tag: "editing",
    draft: {
      identity: null,
      analysisKindSelection: jobCreateAnalysisKindSelection(null),
      description: "",
      specification: ""
    }
  }
};

function freezeIdentity(identity: JobCreateIdentity): JobCreateIdentity {
  return Object.freeze({ ...identity });
}

function freezeAttempt(
  attempt: PreparedJobCreateAttempt,
  selection: JobCreateDraft["analysisKindSelection"] = attempt.analysisKindSelection
): PreparedJobCreateAttempt {
  return Object.freeze({
    ...attempt,
    analysisKindSelection: selection,
    draft: Object.freeze({
      ...attempt.draft,
      identity: freezeIdentity(attempt.draft.identity)
    })
  });
}

function freezeWorkflow(workflow: JobCreateWorkflow, previous?: JobCreateControllerState): JobCreateWorkflow {
  const sourceSelection = workflow.tag === "editing"
    ? workflow.draft.analysisKindSelection : workflow.attempt.analysisKindSelection;
  if (workflow.tag !== "editing" && sourceSelection.ref !== workflow.attempt.draft.analysisKindRef) {
    throw new Error("Cannot restore Job-create workflow: the selected Analysis kind differs from the prepared request.");
  }
  const priorSelection = previous === undefined ? undefined : jobCreateSelectionAuthority(previous.workflow);
  const selection = sourceSelection === priorSelection ? sourceSelection : Object.freeze({ ...sourceSelection });
  if (workflow.tag === "editing") {
    return Object.freeze({
      ...workflow,
      draft: Object.freeze({
        ...workflow.draft,
        analysisKindSelection: selection,
        ...(workflow.draft.identity === null
          ? {}
          : { identity: freezeIdentity(workflow.draft.identity) })
      })
    });
  }
  if (workflow.tag === "committed") {
    return Object.freeze({
      ...workflow,
      attempt: freezeAttempt(workflow.attempt, selection),
      response: Object.freeze({ ...workflow.response }),
      jobRead: Object.freeze({ ...workflow.jobRead })
    });
  }
  if (workflow.tag === "rejected") {
    return Object.freeze({
      ...workflow,
      attempt: freezeAttempt(workflow.attempt, selection),
      rejection: Object.freeze({ ...workflow.rejection })
    });
  }
  if (workflow.tag === "unconfirmed") {
    return Object.freeze({
      ...workflow,
      attempt: freezeAttempt(workflow.attempt, selection),
      uncertainty: Object.freeze({ ...workflow.uncertainty })
    });
  }
  return Object.freeze({
    ...workflow,
    attempt: freezeAttempt(workflow.attempt, selection),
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
  previous?: JobCreateControllerState
): JobCreateControllerState {
  return Object.freeze({
    workflow: workflow === previous?.workflow
      ? previous.workflow
      : freezeWorkflow(workflow, previous)
  });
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
}

export function createJobCreateController(
  initial: JobCreateControllerState = initialState
): JobCreateController {
  rejectActiveInitialState(initial);
  const state = createPublishedStateController(
    freezeControllerState(initial.workflow)
  );

  const withWorkflow = (
    current: JobCreateControllerState,
    workflow: JobCreateWorkflow
  ): JobCreateControllerState => freezeControllerState(workflow, current);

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
    if (result !== undefined && typeof result === "object" && result !== null) {
      const published = state.read();
      if ("tag" in result) result = published.workflow as Result;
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
  ) => {
    let accepted: JobCreateEditingWorkflow | undefined;
    state.revise((current) => {
      if (current.workflow !== candidate) return current;
      const workflow = editJobCreateDraft(candidate, { analysisKindRef }, createIdentity);
      const next = withWorkflow(current, workflow);
      accepted = next.workflow as JobCreateEditingWorkflow;
      return next;
    });
    return accepted;
  };

  const recordPreparationFailure = (
    candidate: JobCreateEditingWorkflow,
    issue: JobCreateEditingIssue
  ) => revise<JobCreateEditingWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const workflow = recordJobCreatePreparationFailure(candidate, issue);
    return { state: withWorkflow(current, workflow), result: workflow };
  });

  const beginSigning = (
    candidate: JobCreateEditingWorkflow,
    attempt: PreparedJobCreateAttempt
  ) => revise<JobCreateSigningWorkflow>((current) => {
    if (
      current.workflow !== candidate ||
      attempt.analysisKindSelection !== candidate.draft.analysisKindSelection ||
      !sameJobCreateDraft(candidate.draft, attempt.draft)
    ) return { state: current };
    const signing = beginJobCreateSigning(candidate, freezeAttempt(attempt));
    return { state: withWorkflow(current, signing), result: signing };
  });

  const beginRetry = (
    candidate: JobCreateRetryCandidate,
    context: Readonly<{
      apiOrigin: string;
      actorRef: PrincipalRef | null;
      credentialImportRunning: boolean;
    }>
  ) => revise<JobCreateSigningWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const decision = jobCreateRetryDecision(candidate, context);
    if (decision.status !== "ready") return { state: current };
    const signing = retryJobCreateUnchanged(candidate);
    return { state: withWorkflow(current, signing), result: signing };
  });

  const recordSigningFailure = (
    candidate: JobCreateSigningWorkflow,
    message: string
  ) => revise<JobCreateWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const outcome = recordJobCreatePreHandoffFailure(candidate, message);
    const workflow = endJobCreateBeforeHandoff(
      current.workflow,
      candidate,
      outcome
    );
    return workflow === current.workflow
      ? { state: current }
      : { state: withWorkflow(current, workflow), result: workflow };
  });

  const recordHandoff = (candidate: JobCreateSigningWorkflow) =>
    revise<JobCreateAwaitingWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const awaiting = markJobCreateAwaitingConfirmation(candidate);
      const workflow = recordJobCreateHandoff(
        current.workflow,
        candidate,
        awaiting
      );
      return workflow === current.workflow
        ? { state: current }
        : { state: withWorkflow(current, workflow), result: awaiting };
    });

  const recordPortFailure = (
    candidate: JobCreateAwaitingWorkflow,
    message: string
  ) => revise<JobCreateUnconfirmedWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const outcome = recordJobCreatePortFailure(candidate, message);
    const workflow = recordJobCreatePortFailureRuntime(
      current.workflow,
      candidate,
      outcome
    );
    return workflow === current.workflow
      ? { state: current }
      : {
          state: withWorkflow(current, workflow),
          result: workflow as JobCreateUnconfirmedWorkflow
        };
  });

  const recordSettled = (
    candidate: JobCreateAwaitingWorkflow,
    result: JobCreateResult
  ) => revise<JobCreateSettledWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const outcome = recordJobCreateResult(candidate, result);
    const workflow = recordJobCreateSettled(
      current.workflow,
      candidate,
      outcome
    );
    return workflow === current.workflow
      ? { state: current }
      : {
          state: withWorkflow(current, workflow),
          result: workflow as JobCreateSettledWorkflow
        };
  });

  const stopWaiting = (candidate: JobCreateAwaitingWorkflow) =>
    revise<JobCreateUnconfirmedWorkflow>((current) => {
      if (current.workflow !== candidate) return { state: current };
      const outcome = stopWaitingForJobCreate(candidate);
      const workflow = stopWaitingForJobCreateRuntime(
        current.workflow,
        candidate,
        outcome
      );
      return workflow === current.workflow
        ? { state: current }
        : {
            state: withWorkflow(current, workflow),
            result: workflow as JobCreateUnconfirmedWorkflow
          };
    });

  const beginCommittedRead = (candidate: JobCreateCommittedWorkflow) =>
    revise<JobCreateCommittedWorkflow>((current) => {
      if (
        current.workflow !== candidate ||
        candidate.jobRead.status === "running"
      ) return { state: current };
      const workflow: JobCreateCommittedWorkflow = {
        ...candidate,
        jobRead: { status: "running" }
      };
      return { state: withWorkflow(current, workflow), result: workflow };
    });

  const recordCommittedReadFailure = (
    candidate: JobCreateCommittedWorkflow,
    message: string
  ) => revise<JobCreateCommittedWorkflow>((current) => {
    if (
      current.workflow !== candidate ||
      candidate.jobRead.status !== "running"
    ) return { state: current };
    const workflow: JobCreateCommittedWorkflow = {
      ...candidate,
      jobRead: { status: "failed", message }
    };
    return { state: withWorkflow(current, workflow), result: workflow };
  });

  const recordCommittedReadSuccess = (candidate: JobCreateCommittedWorkflow) =>
    revise<JobCreateCommittedWorkflow>((current) => {
      if (
        current.workflow !== candidate ||
        candidate.jobRead.status !== "running"
      ) return { state: current };
      const workflow: JobCreateCommittedWorkflow = {
        ...candidate,
        jobRead: { status: "succeeded" }
      };
      return { state: withWorkflow(current, workflow), result: workflow };
    });

  const startNew = (
    candidate: JobCreateStartNewCandidate,
    identity: JobCreateIdentity
  ) => revise<JobCreateEditingWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const workflow = startNewJobCreate(candidate, freezeIdentity(identity));
    return { state: withWorkflow(current, workflow), result: workflow };
  });

  const deriveDraft = (
    candidate: JobCreateDerivationCandidate,
    source: JobCreateDraftSource,
    identity: JobCreateIdentity
  ) => {
    let accepted: JobCreateEditingWorkflow | undefined;
    state.revise((current) => {
      if (current.workflow !== candidate) return current;
      const workflow = deriveJobCreateDraft(source, freezeIdentity(identity));
      const next = withWorkflow(current, workflow);
      accepted = next.workflow as JobCreateEditingWorkflow;
      return next;
    });
    return accepted;
  };

  const discardDraft = (
    candidate: JobCreateDiscardCandidate,
    identity: JobCreateIdentity
  ) => revise<JobCreateEditingWorkflow>((current) => {
    if (current.workflow !== candidate) return { state: current };
    const workflow = discardJobCreateDraft(candidate, () =>
      freezeIdentity(identity)
    );
    return { state: withWorkflow(current, workflow), result: workflow };
  });

  const resetForContext = (
    reason: "credential-change" | "origin-change",
    createIdentity: () => JobCreateIdentity,
    { discardUserDraft = false }: Readonly<{
      discardUserDraft?: boolean;
    }> = {}
  ) => state.revise((current) => {
    const resetWorkflow = resetJobCreateRuntimeForContext(
      current.workflow,
      reason,
      createIdentity
    );
    const workflow = discardUserDraft && resetWorkflow.tag === "editing"
      ? discardJobCreateDraft(resetWorkflow, createIdentity)
      : resetWorkflow;
    const unchangedEditing =
      workflow.tag === "editing" &&
      current.workflow.tag === "editing" &&
      sameJobCreateDraft(
        jobCreateDraft(workflow),
        jobCreateDraft(current.workflow)
      );
    if (workflow === current.workflow || unchangedEditing) return current;
    return withWorkflow(current, workflow);
  });

  const retryDecision = (
    context: Parameters<typeof jobCreateRetryDecision>[1]
  ) => jobCreateRetryDecision(state.read().workflow, context);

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
    beginCommittedRead,
    recordCommittedReadFailure,
    recordCommittedReadSuccess,
    stopWaiting,
    startNew,
    deriveDraft,
    discardDraft,
    resetForContext,
    retryDecision
  });
}
