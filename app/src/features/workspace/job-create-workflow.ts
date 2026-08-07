import { parseJobCreateBody } from "../../api/contract";
import type { JobSpecification } from "../../api/job-specification";
import type { JobCreateResult, JobCreateSuccess } from "../../api/job-create";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { JobReadSuccess } from "../../api/job-read";
import type { JobSnapshot } from "../../api/job-snapshot";
import type { JobRef } from "../../api/job-ref";
import type { OperationRef } from "../../api/operation-ref";
import type { ProjectRef } from "../../api/project-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import { problemSummary } from "../../api/problem-response";

export type JobCreateIdentity = Readonly<{
  jobRef: JobRef;
  operationRef: OperationRef;
}>;

export type JobCreateDraft = Readonly<{
  identity: JobCreateIdentity | null;
  analysisKindRef: AnalysisKindRef | null;
  description: string;
  specification: string;
}>;

export type JobCreateDraftPatch = Partial<
  Pick<JobCreateDraft, "analysisKindRef" | "description" | "specification">
>;

type PreparedJobCreateDraft = Readonly<Omit<
  JobCreateDraft,
  "identity" | "analysisKindRef" | "specification"
> & {
  identity: JobCreateIdentity;
  analysisKindRef: AnalysisKindRef;
  specification: JobSpecification;
}>;

export type PreparedJobCreateAttempt = Readonly<{
  actorRef: PrincipalRef;
  draft: PreparedJobCreateDraft;
  projectRef: ProjectRef;
  body: string;
  url: string;
}>;

type JobCreateRejection = Readonly<{
  httpStatus: number;
  title: string;
}>;

type JobCreateUncertainty = Readonly<{
  cause:
    | "timeout"
    | "network-error"
    | "response-too-large"
    | "malformed-success"
    | "response-processing-failure"
    | "unconfirmed-response"
    | "port-threw"
    | "stopped-waiting"
    | "context-changed";
  httpStatus?: number;
  message: string;
}>;

type SigningResume =
  | { tag: "editing" }
  | { tag: "rejected"; rejection: JobCreateRejection }
  | { tag: "unconfirmed"; uncertainty: JobCreateUncertainty };

export type JobCreateWorkflow =
  | { tag: "editing"; draft: JobCreateDraft; issue?: string }
  | {
      tag: "signing";
      attempt: PreparedJobCreateAttempt;
      resume: SigningResume;
    }
  | {
      tag: "awaiting-confirmation";
      attempt: PreparedJobCreateAttempt;
      resume: SigningResume;
    }
  | {
      tag: "unconfirmed";
      attempt: PreparedJobCreateAttempt;
      uncertainty: JobCreateUncertainty;
      retryIssue?: string;
    }
  | {
      tag: "not-tracked";
      attempt: PreparedJobCreateAttempt;
      uncertainty: JobCreateUncertainty;
      retryIssue?: string;
    }
  | {
      tag: "rejected";
      attempt: PreparedJobCreateAttempt;
      rejection: JobCreateRejection;
      retryIssue?: string;
    }
  | {
      tag: "committed";
      attempt: PreparedJobCreateAttempt;
      httpStatus: 200 | 201;
      response: JobCreateSuccess;
    }
  | {
      tag: "observed";
      attempt: PreparedJobCreateAttempt;
      snapshot: JobSnapshot;
    }
  | {
      tag: "collision";
      attempt: PreparedJobCreateAttempt;
      snapshot: JobSnapshot;
    };

type JobCreateRetryableWorkflow = Extract<
  JobCreateWorkflow,
  { tag: "rejected" | "unconfirmed" }
>;

export type JobCreateRetryBlock =
  | "api-origin"
  | "actor"
  | "credential-import";

export type JobCreateRetryDecision =
  | { status: "unavailable" }
  | {
      status: "blocked";
      reason: JobCreateRetryBlock;
      workflow: JobCreateRetryableWorkflow;
    }
  | { status: "ready"; workflow: JobCreateRetryableWorkflow };

export type JobCreateSigningWorkflow = Extract<
  JobCreateWorkflow,
  { tag: "signing" }
>;
export type JobCreateEditingWorkflow = Extract<
  JobCreateWorkflow,
  { tag: "editing" }
>;
export type JobCreateAwaitingWorkflow = Extract<
  JobCreateWorkflow,
  { tag: "awaiting-confirmation" }
>;
export type JobCreateUnconfirmedWorkflow = Extract<
  JobCreateWorkflow,
  { tag: "unconfirmed" }
>;
export type JobCreateSettledWorkflow = Extract<
  JobCreateWorkflow,
  { tag: "unconfirmed" | "rejected" | "committed" }
>;
export type JobCreateScopeEditCandidate = Extract<
  JobCreateWorkflow,
  { tag: "editing" | "rejected" | "committed" | "observed" }
>;

export function committedJobCreateSnapshot(
  workflow: Extract<JobCreateWorkflow, { tag: "committed" }>
): JobSnapshot | undefined {
  if (workflow.response.replayed) return undefined;
  const request = parseJobCreateBody(workflow.attempt.body);
  return Object.freeze({
    submitterRef: workflow.response.submitterRef,
    analysisKindRef: workflow.response.analysisKindRef,
    createdAt: workflow.response.createdAt,
    description: request.description,
    jobRef: workflow.response.jobRef,
    operationRef: workflow.response.operationRef,
    projectRef: workflow.response.projectRef,
    requestFingerprint: workflow.response.requestFingerprint,
    specificationFingerprint: workflow.response.specificationFingerprint,
    state: "submitted"
  });
}

export function createJobCreateWorkflow(
  draft: JobCreateDraft
): JobCreateEditingWorkflow {
  return { tag: "editing", draft };
}

export function ensureJobCreateIdentity(
  workflow: JobCreateWorkflow,
  createIdentity: () => JobCreateIdentity
): JobCreateWorkflow {
  if (workflow.tag !== "editing") {
    return workflow;
  }
  if (workflow.draft.identity !== null) {
    return workflow;
  }
  return {
    tag: "editing",
    draft: { ...workflow.draft, identity: createIdentity() }
  };
}

export function jobCreateDraft(
  workflow: JobCreateWorkflow
): JobCreateDraft {
  return workflow.tag === "editing" ? workflow.draft : workflow.attempt.draft;
}

export function editJobCreateDraft(
  workflow: JobCreateWorkflow,
  patch: JobCreateDraftPatch,
  createIdentity: () => JobCreateIdentity
): JobCreateEditingWorkflow {
  if (workflow.tag === "editing") {
    return {
      tag: "editing",
      draft: { ...workflow.draft, ...patch }
    };
  }
  if (
    workflow.tag === "rejected" ||
    workflow.tag === "committed" ||
    workflow.tag === "observed"
  ) {
    return {
      tag: "editing",
      draft: {
        ...workflow.attempt.draft,
        identity: createIdentity(),
        ...patch
      }
    };
  }
  throw new Error(`Cannot edit Job-create while ${workflow.tag}.`);
}

export function startNewJobCreate(
  workflow: JobCreateWorkflow,
  nextIdentity: JobCreateIdentity
): JobCreateEditingWorkflow {
  if (workflow.tag !== "committed" && workflow.tag !== "observed") {
    throw new Error(`Cannot start a new Job-create while ${workflow.tag}.`);
  }
  return {
    tag: "editing",
    draft: { ...workflow.attempt.draft, identity: nextIdentity }
  };
}

export function resetJobCreateForCredentialChange(
  workflow: JobCreateWorkflow,
  createIdentity: () => JobCreateIdentity
): JobCreateWorkflow {
  if (jobCreateLocksCredential(workflow)) {
    throw new Error(`Cannot change credential while ${workflow.tag}.`);
  }
  if (
    workflow.tag === "unconfirmed" ||
    workflow.tag === "not-tracked" ||
    workflow.tag === "collision"
  ) {
    return workflow;
  }
  if (
    workflow.tag === "rejected" ||
    workflow.tag === "committed" ||
    workflow.tag === "observed"
  ) {
    return {
      tag: "editing",
      draft: {
        ...workflow.attempt.draft,
        identity: createIdentity(),
        analysisKindRef: null
      }
    };
  }
  const draft = jobCreateDraft(workflow);
  return {
    tag: "editing",
    draft: { ...draft, analysisKindRef: null }
  };
}

export function resetJobCreateForOriginChange(
  workflow: JobCreateWorkflow,
  createIdentity: () => JobCreateIdentity
): JobCreateWorkflow {
  if (
    workflow.tag === "signing" &&
    workflow.resume.tag === "unconfirmed"
  ) {
    return {
      tag: "unconfirmed",
      attempt: workflow.attempt,
      uncertainty: workflow.resume.uncertainty
    };
  }
  if (workflow.tag === "awaiting-confirmation") {
    return workflow.resume.tag === "unconfirmed"
      ? preservePriorUncertainty(
          workflow,
          "The retry was interrupted by an API origin change."
        )
      : contextChanged(workflow.attempt);
  }
  if (
    workflow.tag === "unconfirmed" ||
    workflow.tag === "not-tracked" ||
    workflow.tag === "collision"
  ) {
    return workflow;
  }
  if (
    workflow.tag === "rejected" ||
    workflow.tag === "committed" ||
    workflow.tag === "observed" ||
    (workflow.tag === "signing" && workflow.resume.tag === "rejected")
  ) {
    return {
      tag: "editing",
      draft: {
        ...workflow.attempt.draft,
        identity: createIdentity(),
        analysisKindRef: null
      }
    };
  }
  const draft = jobCreateDraft(workflow);
  return {
    tag: "editing",
    draft: { ...draft, analysisKindRef: null }
  };
}

export function recordJobCreatePreparationFailure(
  workflow: JobCreateWorkflow,
  message: string
): JobCreateEditingWorkflow {
  if (workflow.tag !== "editing") {
    throw new Error(`Cannot record preparation failure while ${workflow.tag}.`);
  }
  return {
    tag: "editing",
    draft: workflow.draft,
    issue: message
  };
}

export function beginJobCreateSigning(
  workflow: JobCreateWorkflow,
  attempt: PreparedJobCreateAttempt
): JobCreateSigningWorkflow {
  if (
    workflow.tag !== "editing" ||
    !sameJobCreateDraft(workflow.draft, attempt.draft)
  ) {
    throw new Error("Prepared Job-create attempt does not match the editable draft.");
  }
  return { tag: "signing", attempt, resume: { tag: "editing" } };
}

export function retryJobCreateUnchanged(
  workflow: JobCreateWorkflow
): JobCreateSigningWorkflow {
  if (workflow.tag === "rejected") {
    return {
      tag: "signing",
      attempt: workflow.attempt,
      resume: { tag: "rejected", rejection: workflow.rejection }
    };
  }
  if (workflow.tag === "unconfirmed") {
    return {
      tag: "signing",
      attempt: workflow.attempt,
      resume: { tag: "unconfirmed", uncertainty: workflow.uncertainty }
    };
  }
  throw new Error(`Cannot retry Job-create while ${workflow.tag}.`);
}

export function recordJobCreatePreHandoffFailure(
  workflow: JobCreateWorkflow,
  message: string
): JobCreateWorkflow {
  if (workflow.tag !== "signing") {
    throw new Error(`Cannot record signing failure while ${workflow.tag}.`);
  }
  if (workflow.resume.tag === "editing") {
    return {
      tag: "editing",
      draft: workflow.attempt.draft,
      issue: message
    };
  }
  if (workflow.resume.tag === "rejected") {
    return {
      tag: "rejected",
      attempt: workflow.attempt,
      rejection: workflow.resume.rejection,
      retryIssue: message
    };
  }
  return {
    tag: "unconfirmed",
    attempt: workflow.attempt,
    uncertainty: workflow.resume.uncertainty,
    retryIssue: message
  };
}

export function markJobCreateAwaitingConfirmation(
  workflow: JobCreateWorkflow
): JobCreateAwaitingWorkflow {
  if (workflow.tag !== "signing") {
    throw new Error(`Cannot hand off Job-create while ${workflow.tag}.`);
  }
  return {
    tag: "awaiting-confirmation",
    attempt: workflow.attempt,
    resume: workflow.resume
  };
}

export function recordJobCreateResult(
  workflow: JobCreateWorkflow,
  result: JobCreateResult
): JobCreateSettledWorkflow {
  if (workflow.tag !== "awaiting-confirmation") {
    throw new Error(`Cannot record Job-create result while ${workflow.tag}.`);
  }
  if (result.status === "committed") {
    return {
      tag: "committed",
      attempt: workflow.attempt,
      httpStatus: result.httpStatus,
      response: result.response
    };
  }
  if (result.status === "rejected") {
    const rejection = {
      httpStatus: result.httpStatus,
      title: problemSummary(result.problem)
    };
    if (workflow.resume.tag === "unconfirmed") {
      return preservePriorUncertainty(
        workflow,
        `The retry was not accepted (${rejection.httpStatus}): ${rejection.title}`
      );
    }
    return {
      tag: "rejected",
      attempt: workflow.attempt,
      rejection
    };
  }
  const message = result.cause === "unconfirmed-response"
    ? `${problemSummary(result.problem)} — ${result.message}`
    : result.message;
  if (workflow.resume.tag === "unconfirmed") {
    return preservePriorUncertainty(workflow, message);
  }
  return {
    tag: "unconfirmed",
    attempt: workflow.attempt,
    uncertainty: {
      cause: result.cause,
      ...("httpStatus" in result ? { httpStatus: result.httpStatus } : {}),
      message
    }
  };
}

export function recordJobCreatePortFailure(
  workflow: JobCreateWorkflow,
  message: string
): JobCreateUnconfirmedWorkflow {
  if (workflow.tag !== "awaiting-confirmation") {
    throw new Error(`Cannot record Job-create port failure while ${workflow.tag}.`);
  }
  if (workflow.resume.tag === "unconfirmed") {
    return preservePriorUncertainty(workflow, message);
  }
  return {
    tag: "unconfirmed",
    attempt: workflow.attempt,
    uncertainty: { cause: "port-threw", message }
  };
}

export function stopWaitingForJobCreate(
  workflow: JobCreateWorkflow
): JobCreateUnconfirmedWorkflow {
  if (workflow.tag !== "awaiting-confirmation") {
    throw new Error(`Cannot stop waiting for Job-create while ${workflow.tag}.`);
  }
  if (workflow.resume.tag === "unconfirmed") {
    return preservePriorUncertainty(
      workflow,
      "Stopped waiting for the retry."
    );
  }
  return {
    tag: "unconfirmed",
    attempt: workflow.attempt,
    uncertainty: {
      cause: "stopped-waiting",
      message:
        "Stopped waiting. The Job may have been created. Retry the same submission."
    }
  };
}

export function stopTrackingJobCreate(
  workflow: JobCreateWorkflow
): JobCreateWorkflow {
  if (workflow.tag !== "unconfirmed") {
    throw new Error(`Cannot stop tracking Job-create while ${workflow.tag}.`);
  }
  return { ...workflow, tag: "not-tracked" };
}

export function resumeTrackingJobCreate(
  workflow: JobCreateWorkflow
): JobCreateWorkflow {
  if (workflow.tag !== "not-tracked") {
    throw new Error(`Cannot resume tracking Job-create while ${workflow.tag}.`);
  }
  return { ...workflow, tag: "unconfirmed" };
}

export function startDifferentJobCreate(
  workflow: JobCreateWorkflow,
  nextIdentity: JobCreateIdentity
): JobCreateEditingWorkflow {
  if (workflow.tag !== "not-tracked" && workflow.tag !== "collision") {
    throw new Error(`Cannot replace Job-create while ${workflow.tag}.`);
  }
  return {
    tag: "editing",
    draft: { ...workflow.attempt.draft, identity: nextIdentity }
  };
}

/** Resolve interrupted creation to a compatible current Job, not HTTP causality. */
export function observeJobCreateFromRead(
  workflow: JobCreateWorkflow,
  response: JobReadSuccess
): JobCreateWorkflow {
  if (workflow.tag !== "unconfirmed" && workflow.tag !== "not-tracked") {
    return workflow;
  }
  const { draft } = workflow.attempt;
  const { job: snapshot, specification } = response;
  if (
    snapshot.jobRef !== draft.identity.jobRef &&
    snapshot.operationRef !== draft.identity.operationRef
  ) return workflow;
  // Description is editable and request-fingerprint derivation is unpublished;
  // neither can be used to reconcile the preserved request with a current Job.
  return snapshot.jobRef === draft.identity.jobRef &&
    snapshot.operationRef === draft.identity.operationRef &&
    snapshot.submitterRef === workflow.attempt.actorRef &&
    snapshot.projectRef === workflow.attempt.projectRef &&
    snapshot.analysisKindRef === draft.analysisKindRef &&
    specification === draft.specification
    ? { tag: "observed", attempt: workflow.attempt, snapshot }
    : { tag: "collision", attempt: workflow.attempt, snapshot };
}

export function jobCreateCanEdit(workflow: JobCreateWorkflow): boolean {
  return workflow.tag === "editing" || workflow.tag === "rejected";
}

export function jobCreateCanChangeScope(
  workflow: JobCreateWorkflow
): workflow is JobCreateScopeEditCandidate {
  return (
    workflow.tag === "editing" ||
    workflow.tag === "rejected" ||
    workflow.tag === "committed" ||
    workflow.tag === "observed"
  );
}

export function jobCreateLocksCredential(workflow: JobCreateWorkflow): boolean {
  return (
    workflow.tag === "signing" ||
    workflow.tag === "awaiting-confirmation"
  );
}

export function jobCreateHasTabLocalRecovery(
  workflow: JobCreateWorkflow
): boolean {
  return (
    workflow.tag === "awaiting-confirmation" ||
    workflow.tag === "unconfirmed" ||
    workflow.tag === "not-tracked" ||
    (workflow.tag === "signing" && workflow.resume.tag === "unconfirmed")
  );
}

export function jobCreateRetryDecision(
  workflow: JobCreateWorkflow,
  context: Readonly<{
    apiOrigin: string;
    actorRef: PrincipalRef | null;
    credentialImportOpen: boolean;
  }>
): JobCreateRetryDecision {
  if (workflow.tag !== "rejected" && workflow.tag !== "unconfirmed") {
    return { status: "unavailable" };
  }
  const attemptOrigin = jobCreateAttemptOrigin(workflow.attempt.url);
  const reason =
    attemptOrigin === undefined || attemptOrigin !== context.apiOrigin
      ? "api-origin"
      : workflow.attempt.actorRef !== context.actorRef
        ? "actor"
        : context.credentialImportOpen
          ? "credential-import"
          : null;
  return reason === null
    ? { status: "ready", workflow }
    : { status: "blocked", reason, workflow };
}

export function jobCreateRetryBlockedMessage(
  decision: Extract<JobCreateRetryDecision, { status: "blocked" }>
): string {
  const { workflow } = decision;
  const attemptOrigin = jobCreateAttemptOrigin(workflow.attempt.url);
  switch (decision.reason) {
    case "api-origin":
      return attemptOrigin === undefined
        ? "This preserved submission has invalid API-origin information. Start a different submission."
        : `This submission targets a different API origin. Restore ${attemptOrigin} to retry the preserved submission.`;
    case "actor":
      return `This submission was signed as ${workflow.attempt.actorRef}. Import a credential for that principal to retry the preserved submission.`;
    case "credential-import":
      return `${jobCreateMessage(workflow)} — Finish or cancel credential replacement before retrying.`;
  }
}

export function jobCreateAttemptOrigin(value: string): string | undefined {
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
}

type JobCreateNonEditingWorkflow = Exclude<
  JobCreateWorkflow,
  JobCreateEditingWorkflow
>;

export function jobCreateMessage(
  workflow: JobCreateEditingWorkflow
): string | undefined;
export function jobCreateMessage(workflow: JobCreateNonEditingWorkflow): string;
export function jobCreateMessage(
  workflow: JobCreateWorkflow
): string | undefined;
export function jobCreateMessage(
  workflow: JobCreateWorkflow
): string | undefined {
  switch (workflow.tag) {
    case "editing":
      return workflow.issue;
    case "signing":
      return workflow.resume.tag === "editing"
        ? "Preparing submission."
        : "Preparing retry.";
    case "awaiting-confirmation":
      return "Waiting for the API response.";
    case "unconfirmed":
      return workflow.retryIssue === undefined
        ? workflow.uncertainty.message
        : `${workflow.retryIssue} The earlier submission is still unconfirmed.`;
    case "not-tracked":
      return "Automatic recovery is paused. The Job may still have been created.";
    case "rejected":
      return (
        workflow.retryIssue ??
        `Not accepted (${workflow.rejection.httpStatus}): ${workflow.rejection.title}`
      );
    case "committed":
      return `${workflow.response.replayed ? "Already submitted" : "Submitted"} (${workflow.httpStatus}): ${workflow.response.jobRef}`;
    case "observed":
      return "The create response was lost, but a matching Job exists.";
    case "collision":
      return `A different Job uses ${workflow.snapshot.jobRef}. Start a new submission.`;
  }
}

export function sameJobCreateDraft(
  left: JobCreateDraft,
  right: JobCreateDraft
): boolean {
  return (
    left.identity?.jobRef === right.identity?.jobRef &&
    left.identity?.operationRef === right.identity?.operationRef &&
    left.analysisKindRef === right.analysisKindRef &&
    left.description === right.description &&
    left.specification === right.specification
  );
}

function contextChanged(
  attempt: PreparedJobCreateAttempt
): JobCreateWorkflow {
  return {
    tag: "unconfirmed",
    attempt,
    uncertainty: {
      cause: "context-changed",
      message:
        "The API origin changed before job acceptance was confirmed. Restore that origin to retry the same submission."
    }
  };
}

function preservePriorUncertainty(
  workflow: JobCreateAwaitingWorkflow,
  retryIssue: string
): JobCreateUnconfirmedWorkflow {
  if (workflow.resume.tag !== "unconfirmed") {
    throw new Error("Job-create retry has no prior uncertainty to preserve.");
  }
  return {
    tag: "unconfirmed",
    attempt: workflow.attempt,
    uncertainty: workflow.resume.uncertainty,
    retryIssue
  };
}
