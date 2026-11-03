import type {
  JobSpecification,
  JobSpecificationErrorKind
} from "../../api/job-specification";
import type { JobCreateResult, JobCreateSuccess } from "../../api/job-create";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { JobReadSuccess } from "../../api/job-read";
import type { OperationRef } from "../../api/operation-ref";
import type { ProjectRef } from "../../api/project-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import { problemResponseSummary, problemSummary } from "../../api/problem-response";
import { CREDENTIAL_MESSAGES } from "./credential-presentation";

export type JobCreateIdentity = Readonly<{
  operationRef: OperationRef;
}>;

export type JobCreateAnalysisKindSelection = Readonly<{
  ref: AnalysisKindRef | null;
}>;

export function jobCreateAnalysisKindSelection(ref: AnalysisKindRef | null): JobCreateAnalysisKindSelection {
  return Object.freeze({ ref });
}

export type JobCreateDraft = Readonly<{
  identity: JobCreateIdentity | null;
  analysisKindSelection: JobCreateAnalysisKindSelection;
  description: string;
  specification: string;
}>;

export type JobCreateDraftPatch = Partial<Readonly<{
  analysisKindRef: AnalysisKindRef | null;
  description: string;
  specification: string;
}>>;

type JobCreateDraftView = Readonly<{
  identity: JobCreateIdentity | null;
  analysisKindRef: AnalysisKindRef | null;
  description: string;
  specification: string;
}>;

export type JobCreateDraftSource = Readonly<
  Pick<JobCreateDraft, "description" | "specification"> & {
    analysisKindRef: AnalysisKindRef;
  }
>;

export type JobCreateEditingIssue =
  | Readonly<{ kind: "operation"; message: string }>
  | Readonly<{ kind: "input"; message: string; target: "description" }>
  | Readonly<{
      kind: "input";
      message: string;
      target: "analysis-input";
      reason: JobSpecificationErrorKind;
    }>;

type PreparedJobCreateDraft = Readonly<Omit<
  JobCreateDraftView,
  "identity" | "analysisKindRef" | "specification"
> & {
  identity: JobCreateIdentity;
  analysisKindRef: AnalysisKindRef;
  specification: JobSpecification;
}>;

export type PreparedJobCreateAttempt = Readonly<{
  actorRef: PrincipalRef;
  analysisKindSelection: JobCreateAnalysisKindSelection;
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
  | { tag: "editing"; draft: JobCreateDraft; issue?: JobCreateEditingIssue }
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
      jobRead:
        | { status: "pending" }
        | { status: "running" }
        | { status: "failed"; message: string }
        | { status: "succeeded" };
    };

type JobCreateRetryableWorkflow = Extract<
  JobCreateWorkflow,
  { tag: "rejected" | "unconfirmed" }
>;

export type JobCreateRetryBlock =
  | "invalid-api-origin"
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
export type JobCreateCommittedWorkflow = Extract<
  JobCreateWorkflow,
  { tag: "committed" }
>;
export type JobCreateScopeEditCandidate = Extract<
  JobCreateWorkflow,
  { tag: "editing" | "rejected" | "committed" }
>;
export type JobCreateDerivationCandidate = Extract<
  JobCreateWorkflow,
  { tag: "editing" | "committed" }
>;
export type JobCreateDiscardCandidate = Extract<
  JobCreateWorkflow,
  { tag: "editing" | "rejected" }
>;

/** Bind a current Job read to the immutable facts in a committed create receipt. */
export function committedJobCreateMatchesRead(
  workflow: JobCreateCommittedWorkflow,
  response: JobReadSuccess
): boolean {
  const receipt = workflow.response;
  const job = response.job;
  return job.submitterRef === receipt.submitterRef &&
    job.analysisKindRef === receipt.analysisKindRef &&
    job.createdAt === receipt.createdAt &&
    job.jobRef === receipt.jobRef &&
    job.operationRef === receipt.operationRef &&
    job.projectRef === receipt.projectRef &&
    job.requestFingerprint === receipt.requestFingerprint &&
    job.specificationFingerprint === receipt.specificationFingerprint &&
    response.specification === workflow.attempt.draft.specification;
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
  if (workflow.tag !== "editing" || workflow.draft.identity !== null) {
    return workflow;
  }
  return {
    tag: "editing",
    draft: { ...workflow.draft, identity: createIdentity() }
  };
}

export function jobCreateDraft(workflow: JobCreateWorkflow): JobCreateDraftView {
  if (workflow.tag !== "editing") return workflow.attempt.draft;
  const { analysisKindSelection, ...draft } = workflow.draft;
  return { ...draft, analysisKindRef: analysisKindSelection.ref };
}

export function editableJobCreateDraft(draft: JobCreateDraftView, selection = jobCreateAnalysisKindSelection(draft.analysisKindRef)): JobCreateDraft {
  const { analysisKindRef: _analysisKindRef, ...rest } = draft;
  return { ...rest, analysisKindSelection: selection };
}

export function jobCreateSelectionAuthority(workflow: JobCreateWorkflow): object {
  return workflow.tag === "editing" ? workflow.draft.analysisKindSelection : workflow.attempt.analysisKindSelection;
}

export function jobCreateHasUserDraft(workflow: JobCreateWorkflow): boolean {
  return workflow.tag === "editing" &&
    (workflow.draft.description !== "" || workflow.draft.specification !== "");
}

export function editJobCreateDraft(
  workflow: JobCreateWorkflow,
  patch: JobCreateDraftPatch,
  createIdentity: () => JobCreateIdentity
): JobCreateEditingWorkflow {
  const { analysisKindRef, ...textPatch } = patch;
  if (workflow.tag === "editing") {
    return { tag: "editing", draft: { ...workflow.draft, ...textPatch,
      ...(analysisKindRef === undefined ? {} : { analysisKindSelection: jobCreateAnalysisKindSelection(analysisKindRef) }) } };
  }
  if (workflow.tag === "rejected" || workflow.tag === "committed") {
    const { analysisKindRef: _previousKind, ...draft } = workflow.attempt.draft;
    return {
      tag: "editing",
      draft: {
        ...draft,
        identity: createIdentity(),
        analysisKindSelection: analysisKindRef === undefined
          ? workflow.attempt.analysisKindSelection : jobCreateAnalysisKindSelection(analysisKindRef),
        ...textPatch
      }
    };
  }
  throw new Error(`Cannot edit Job-create while ${workflow.tag}.`);
}

export function discardJobCreateDraft(
  workflow: JobCreateDiscardCandidate,
  createIdentity: () => JobCreateIdentity
): JobCreateEditingWorkflow {
  return {
    tag: "editing",
    draft: {
      identity: createIdentity(),
      analysisKindSelection: jobCreateAnalysisKindSelection(jobCreateDraft(workflow).analysisKindRef),
      description: "",
      specification: ""
    }
  };
}

export function startNewJobCreate(
  workflow: JobCreateWorkflow,
  nextIdentity: JobCreateIdentity
): JobCreateEditingWorkflow {
  if (workflow.tag !== "committed") {
    throw new Error(`Cannot start a new Job-create while ${workflow.tag}.`);
  }
  const { analysisKindRef, ...draft } = workflow.attempt.draft;
  return {
    tag: "editing",
    draft: { ...draft, analysisKindSelection: jobCreateAnalysisKindSelection(analysisKindRef), identity: nextIdentity }
  };
}

export function deriveJobCreateDraft(
  source: JobCreateDraftSource,
  identity: JobCreateIdentity
): JobCreateEditingWorkflow {
  return {
    tag: "editing",
    draft: { identity, analysisKindSelection: jobCreateAnalysisKindSelection(source.analysisKindRef),
      description: source.description, specification: source.specification }
  };
}

export function resetJobCreateForCredentialChange(
  workflow: JobCreateWorkflow,
  createIdentity: () => JobCreateIdentity
): JobCreateWorkflow {
  if (jobCreateLocksCredential(workflow)) {
    throw new Error(`Cannot change credential while ${workflow.tag}.`);
  }
  if (workflow.tag === "unconfirmed") return workflow;
  if (workflow.tag === "rejected" || workflow.tag === "committed") {
    return {
      tag: "editing",
      draft: {
        description: workflow.attempt.draft.description,
        specification: workflow.attempt.draft.specification,
        identity: createIdentity(),
        analysisKindSelection: jobCreateAnalysisKindSelection(null)
      }
    };
  }
  const draft = jobCreateDraft(workflow);
  return { tag: "editing", draft: { identity: draft.identity, description: draft.description,
    specification: draft.specification, analysisKindSelection: jobCreateAnalysisKindSelection(null) } };
}

export function resetJobCreateForOriginChange(
  workflow: JobCreateWorkflow,
  createIdentity: () => JobCreateIdentity
): JobCreateWorkflow {
  if (workflow.tag === "signing" && workflow.resume.tag === "unconfirmed") {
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
  if (workflow.tag === "unconfirmed") return workflow;
  if (
    workflow.tag === "rejected" ||
    workflow.tag === "committed" ||
    (workflow.tag === "signing" && workflow.resume.tag === "rejected")
  ) {
    return {
      tag: "editing",
      draft: {
        description: workflow.attempt.draft.description,
        specification: workflow.attempt.draft.specification,
        identity: createIdentity(),
        analysisKindSelection: jobCreateAnalysisKindSelection(null)
      }
    };
  }
  const draft = jobCreateDraft(workflow);
  return { tag: "editing", draft: { identity: draft.identity, description: draft.description,
    specification: draft.specification, analysisKindSelection: jobCreateAnalysisKindSelection(null) } };
}

export function recordJobCreatePreparationFailure(
  workflow: JobCreateWorkflow,
  issue: JobCreateEditingIssue
): JobCreateEditingWorkflow {
  if (workflow.tag !== "editing") {
    throw new Error(`Cannot record preparation failure while ${workflow.tag}.`);
  }
  return { tag: "editing", draft: workflow.draft, issue };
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
      draft: editableJobCreateDraft(workflow.attempt.draft, workflow.attempt.analysisKindSelection),
      issue: { kind: "operation", message }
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
      response: result.response,
      jobRead: { status: "pending" }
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
    return { tag: "rejected", attempt: workflow.attempt, rejection };
  }
  const explanation = result.cause === "unconfirmed-response"
    ? problemResponseSummary(result) : undefined;
  const message = explanation === undefined ? result.message : `${explanation} — ${result.message}`;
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
    return preservePriorUncertainty(workflow, "Stopped waiting for the retry.");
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

export function jobCreateCanEdit(workflow: JobCreateWorkflow): boolean {
  return workflow.tag === "editing" || workflow.tag === "rejected";
}

export function jobCreateCanChangeScope(
  workflow: JobCreateWorkflow
): workflow is JobCreateScopeEditCandidate {
  return workflow.tag === "editing" ||
    workflow.tag === "rejected" ||
    workflow.tag === "committed";
}

export function jobCreateLocksCredential(workflow: JobCreateWorkflow): boolean {
  return workflow.tag === "signing" || workflow.tag === "awaiting-confirmation";
}

export function jobCreateHasTabLocalRecovery(
  workflow: JobCreateWorkflow
): boolean {
  return workflow.tag === "awaiting-confirmation" ||
    workflow.tag === "unconfirmed" ||
    (workflow.tag === "signing" && workflow.resume.tag === "unconfirmed");
}

export function jobCreateRetryDecision(
  workflow: JobCreateWorkflow,
  context: Readonly<{
    apiOrigin: string;
    actorRef: PrincipalRef | null;
    credentialImportRunning: boolean;
  }>
): JobCreateRetryDecision {
  if (workflow.tag !== "rejected" && workflow.tag !== "unconfirmed") {
    return { status: "unavailable" };
  }
  const attemptOrigin = jobCreateAttemptOrigin(workflow.attempt.url);
  const reason =
    attemptOrigin === undefined
      ? "invalid-api-origin"
      : attemptOrigin !== context.apiOrigin
      ? "api-origin"
      : workflow.attempt.actorRef !== context.actorRef
        ? "actor"
        : context.credentialImportRunning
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
    case "invalid-api-origin":
      return "This preserved submission has invalid API-origin information. Start a new submission.";
    case "api-origin":
      return `This submission targets a different API origin. Restore ${attemptOrigin} to retry the preserved submission.`;
    case "actor":
      return `Select or add ${workflow.attempt.actorRef} to retry the preserved submission.`;
    case "credential-import":
      return CREDENTIAL_MESSAGES.finishImportBeforeRetry;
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

export function jobCreateMessage(workflow: JobCreateNonEditingWorkflow): string {
  switch (workflow.tag) {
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
    case "rejected":
      return workflow.retryIssue ??
        `Not accepted (${workflow.rejection.httpStatus}): ${workflow.rejection.title}`;
    case "committed":
      return `${workflow.response.replayed ? "Already submitted" : "Submitted"} (${workflow.httpStatus}): ${workflow.response.jobRef}`;
  }
}

export function sameJobCreateDraft(
  left: JobCreateDraft | JobCreateDraftView,
  right: JobCreateDraft | JobCreateDraftView
): boolean {
  return left.identity?.operationRef === right.identity?.operationRef &&
    ("analysisKindSelection" in left ? left.analysisKindSelection.ref : left.analysisKindRef) ===
      ("analysisKindSelection" in right ? right.analysisKindSelection.ref : right.analysisKindRef) &&
    left.description === right.description &&
    left.specification === right.specification;
}

function contextChanged(attempt: PreparedJobCreateAttempt): JobCreateWorkflow {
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
