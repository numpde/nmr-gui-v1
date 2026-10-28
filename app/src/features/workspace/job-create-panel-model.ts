import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { JobRef } from "../../api/job-ref";
import type { OperationRef } from "../../api/operation-ref";
import type { ProjectRef } from "../../api/project-ref";
import {
  jobCreateCanEdit,
  jobCreateDraft,
  jobCreateMessage,
  jobCreateRetryBlockedMessage,
  type JobCreateCommittedWorkflow,
  type JobCreateEditingIssue,
  type JobCreateRetryDecision,
  type JobCreateWorkflow
} from "./job-create-workflow";
import type {
  JobCreateStartAdmission,
  JobCreateStartBlockReason
} from "./job-create-start-admission";
import { PROJECT_DIRECTORY_LABELS } from "./directory-presentation";
import { JOB_CREATE_LABELS } from "./job-create-presentation";
import { ACTION_LABELS } from "../../ui/action-presentation";

/**
 * @displayWhen Job creation is blocked by a missing admitted credential or a non-HTTPS API origin.
 * @evidence The gate establishes these prerequisites only, not authorization; API origin is deployment configuration and cannot be changed with a GUI selector.
 */
const JOB_CREATE_CREDENTIAL_REQUIRED_MESSAGE = "Choose a credential for this API before creating a Job. If the API address uses HTTP rather than HTTPS, ask the service operator to correct the configuration.";

export type JobCreateStartView =
  | Readonly<{ status: "ready" }>
  | Readonly<{
      status: "blocked";
      reason: JobCreateStartBlockReason;
    }>;

export type JobCreateDraftView = Readonly<{
  displayedProjectRef: ProjectRef | null;
  analysisKindRef: AnalysisKindRef | null;
  operationRef: OperationRef | null;
  description: string;
  specification: string;
  locked: boolean;
}>;

export type JobCreateUnconfirmedRecoveryView = Readonly<{
  outcomeMessage: string;
  retryBlockedMessage: string | undefined;
  canRetrySubmission: boolean;
}>;

export type JobCreateEditingView = Readonly<{
  kind: "editing";
  start: JobCreateStartView;
  issue: JobCreateEditingIssue | undefined;
}>;

export type JobCreateSigningView = Readonly<{
  kind: "signing";
  busyCommand: string;
  cancelPreparationLabel: string;
  statusMessage: string;
}>;

export type JobCreateAwaitingView = Readonly<{
  kind: "awaiting-confirmation";
  busyCommand: string;
  statusMessage: string;
}>;

export type JobCreateUnconfirmedView = Readonly<{
  kind: "unconfirmed";
  recovery: JobCreateUnconfirmedRecoveryView;
  focusStatus: boolean;
}>;

export type JobCreateRejectedView = Readonly<{
  kind: "rejected";
  outcomeMessage: string;
  retryBlockedMessage: string | undefined;
  retryAllowed: boolean;
  focusStatus: boolean;
}>;

export type JobCreateCommittedResultView = Readonly<{
  replayed: boolean;
  httpStatus: 200 | 201;
  jobRef: JobRef;
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  specificationFingerprint: string;
}>;

export type JobCreateCommittedView = Readonly<{
  kind: "committed";
  committedReadAllowed: boolean;
  jobRead: JobCreateCommittedWorkflow["jobRead"];
  result: JobCreateCommittedResultView;
}>;

export type JobCreatePanelMode =
  | JobCreateEditingView
  | JobCreateSigningView
  | JobCreateAwaitingView
  | JobCreateUnconfirmedView
  | JobCreateRejectedView
  | JobCreateCommittedView;

export type JobCreatePanelModel = Readonly<{
  draft: JobCreateDraftView;
  mode: JobCreatePanelMode;
}>;

export type JobCreatePanelModelInput = Readonly<{
  workflow: JobCreateWorkflow;
  retry: JobCreateRetryDecision;
  start: JobCreateStartView;
  selectedProjectRef: ProjectRef | null;
  currentProjectRef: ProjectRef | null;
}>;

export function jobCreateStartView(
  admission: JobCreateStartAdmission
): JobCreateStartView {
  return admission.status === "ready"
    ? Object.freeze({ status: "ready" })
    : Object.freeze({
        status: "blocked",
        reason: admission.reason
      });
}

export function panelJobCreateBlockedMessage(
  reason: JobCreateStartBlockReason
): string {
  switch (reason) {
    case "credential-import":
      return "Finish or cancel adding the credential before creating a Job.";
    case "credential-required":
      return JOB_CREATE_CREDENTIAL_REQUIRED_MESSAGE;
    case "project-loading":
      return "Wait for Project loading to finish before creating a Job.";
    case "project-required":
      return PROJECT_DIRECTORY_LABELS.noSelection;
    case "analysis-kind-required":
      return "No Analysis kind selected.";
    case "workflow-unavailable":
      return "Finish or resolve the current submission before creating another Job.";
  }
}

export function jobCreatePanelModel({
  workflow,
  retry,
  start,
  selectedProjectRef,
  currentProjectRef
}: JobCreatePanelModelInput): JobCreatePanelModel {
  const sourceDraft = jobCreateDraft(workflow);
  const draft = Object.freeze({
    displayedProjectRef: workflow.tag === "editing"
      ? selectedProjectRef
      : workflow.attempt.projectRef,
    analysisKindRef: sourceDraft.analysisKindRef,
    operationRef: sourceDraft.identity?.operationRef ?? null,
    description: sourceDraft.description,
    specification: sourceDraft.specification,
    locked: !jobCreateCanEdit(workflow)
  });

  return Object.freeze({
    draft,
    mode: projectMode({ workflow, retry, start, currentProjectRef })
  });
}

function projectMode({
  workflow,
  retry,
  start,
  currentProjectRef
}: Pick<
  JobCreatePanelModelInput,
  "workflow" | "retry" | "start" | "currentProjectRef"
>): JobCreatePanelMode {
  switch (workflow.tag) {
    case "editing":
      return Object.freeze({
        kind: "editing",
        start,
        issue: workflow.issue
      });
    case "signing":
      return Object.freeze({
        kind: "signing",
        busyCommand: commandLabel(workflow.resume.tag),
        cancelPreparationLabel: workflow.resume.tag === "editing"
          ? ACTION_LABELS.cancelPreparation
          : ACTION_LABELS.cancelRetryPreparation,
        statusMessage: jobCreateMessage(workflow)
      });
    case "awaiting-confirmation":
      return Object.freeze({
        kind: "awaiting-confirmation",
        busyCommand: commandLabel(workflow.resume.tag),
        statusMessage: jobCreateMessage(workflow)
      });
    case "unconfirmed": {
      const invalidMessage = invalidRetryMessage(retry);
      return Object.freeze({
        kind: "unconfirmed",
        recovery: Object.freeze({
          outcomeMessage: invalidMessage ?? jobCreateMessage(workflow),
          retryBlockedMessage: invalidMessage === undefined
            ? retryMessage(retry)
            : undefined,
          canRetrySubmission: retry.status === "ready"
        }),
        focusStatus: retry.status === "blocked"
      });
    }
    case "rejected": {
      const invalidMessage = invalidRetryMessage(retry);
      return Object.freeze({
        kind: "rejected",
        outcomeMessage: invalidMessage ?? jobCreateMessage(workflow),
        retryBlockedMessage: invalidMessage === undefined
          ? retryMessage(retry)
          : undefined,
        retryAllowed: retry.status === "ready",
        focusStatus: retry.status === "blocked"
      });
    }
    case "committed":
      return Object.freeze({
        kind: "committed",
        committedReadAllowed:
          currentProjectRef === workflow.response.projectRef &&
          workflow.jobRead.status !== "running",
        jobRead: Object.freeze({ ...workflow.jobRead }),
        result: Object.freeze({
          replayed: workflow.response.replayed,
          httpStatus: workflow.httpStatus,
          jobRef: workflow.response.jobRef,
          projectRef: workflow.response.projectRef,
          analysisKindRef: workflow.response.analysisKindRef,
          specificationFingerprint: workflow.response.specificationFingerprint
        })
      });
  }
}

function commandLabel(
  resumeTag: "editing" | "rejected" | "unconfirmed"
): string {
  switch (resumeTag) {
    case "editing": return JOB_CREATE_LABELS.create;
    case "rejected": return JOB_CREATE_LABELS.tryAgain;
    case "unconfirmed": return JOB_CREATE_LABELS.retry;
  }
}

function retryMessage(decision: JobCreateRetryDecision): string | undefined {
  return decision.status === "blocked"
    ? jobCreateRetryBlockedMessage(decision)
    : undefined;
}

function invalidRetryMessage(
  decision: JobCreateRetryDecision
): string | undefined {
  return decision.status === "blocked" &&
    decision.reason === "invalid-api-origin"
    ? jobCreateRetryBlockedMessage(decision)
    : undefined;
}
