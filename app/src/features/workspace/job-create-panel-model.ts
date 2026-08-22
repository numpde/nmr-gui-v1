import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { JobRef } from "../../api/job-ref";
import type { OperationRef } from "../../api/operation-ref";
import type { ProjectRef } from "../../api/project-ref";
import {
  jobCreateCanEdit,
  jobCreateDraft,
  jobCreateMessage,
  jobCreateRetryBlockedMessage,
  type JobCreateRetryDecision,
  type JobCreateWorkflow
} from "./job-create-workflow";
import type {
  JobCreateStartBlockReason
} from "./job-create-start-admission";

const INVALID_RECOVERY_MESSAGE =
  "This preserved submission has invalid API-origin information. Start a new submission.";

export type JobCreateStartView =
  | Readonly<{ status: "ready" }>
  | Readonly<{ status: "blocked"; reason: JobCreateStartBlockReason }>;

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
  admissionMessage: string | undefined;
  issueMessage: string | undefined;
  issueTarget: "description" | "analysis-input" | undefined;
}>;

export type JobCreateSigningView = Readonly<{
  kind: "signing";
  busyCommand: string;
  cancelPreparationLabel: "Cancel preparation" | "Cancel retry preparation";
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
  openCreatedJobAllowed: boolean;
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
  admission: Readonly<{ status: "ready" }> | Readonly<{
    status: "blocked";
    reason: JobCreateStartBlockReason;
  }>
): JobCreateStartView {
  return admission.status === "ready"
    ? Object.freeze({ status: "ready" })
    : Object.freeze({ status: "blocked", reason: admission.reason });
}

export function jobCreateStartBlockedMessage(
  reason: JobCreateStartBlockReason
): string {
  switch (reason) {
    case "credential-import":
      return "Finish or cancel adding the user before creating a Job.";
    case "credential-required":
      return "Add or select a user with signing access under an HTTPS API origin before creating a Job.";
    case "project-loading":
      return "Wait for Project loading to finish before creating a Job.";
    case "project-required":
      return "No project selected.";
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
        start: copyStartView(start),
        admissionMessage: start.status === "blocked"
          ? jobCreateStartBlockedMessage(start.reason)
          : undefined,
        issueMessage: jobCreateMessage(workflow),
        issueTarget: workflow.issue?.target
      });
    case "signing":
      return Object.freeze({
        kind: "signing",
        busyCommand: commandLabel(workflow.resume.tag),
        cancelPreparationLabel: workflow.resume.tag === "editing"
          ? "Cancel preparation"
          : "Cancel retry preparation",
        statusMessage: jobCreateMessage(workflow)
      });
    case "awaiting-confirmation":
      return Object.freeze({
        kind: "awaiting-confirmation",
        busyCommand: commandLabel(workflow.resume.tag),
        statusMessage: jobCreateMessage(workflow)
      });
    case "unconfirmed": {
      const invalid = projectedOrigin(workflow.attempt.url) === undefined;
      const outcomeMessage = invalid
        ? INVALID_RECOVERY_MESSAGE
        : jobCreateMessage(workflow);
      return Object.freeze({
        kind: "unconfirmed",
        recovery: Object.freeze({
          outcomeMessage,
          retryBlockedMessage: invalid ? undefined : retryMessage(retry),
          canRetrySubmission: !invalid && retry.status === "ready"
        }),
        focusStatus: invalid || retry.status === "blocked"
      });
    }
    case "rejected": {
      const valid = projectedOrigin(workflow.attempt.url) !== undefined;
      return Object.freeze({
        kind: "rejected",
        outcomeMessage: valid
          ? jobCreateMessage(workflow)
          : INVALID_RECOVERY_MESSAGE,
        retryBlockedMessage: valid ? retryMessage(retry) : undefined,
        retryAllowed: valid && retry.status === "ready",
        focusStatus: !valid || retry.status === "blocked"
      });
    }
    case "committed":
      return Object.freeze({
        kind: "committed",
        openCreatedJobAllowed: currentProjectRef === workflow.response.projectRef,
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

function copyStartView(start: JobCreateStartView): JobCreateStartView {
  return start.status === "ready"
    ? Object.freeze({ status: "ready" })
    : Object.freeze({ status: "blocked", reason: start.reason });
}

function commandLabel(
  resumeTag: "editing" | "rejected" | "unconfirmed"
): string {
  switch (resumeTag) {
    case "editing": return "Create job";
    case "rejected": return "Try same submission again";
    case "unconfirmed": return "Retry same submission";
  }
}

function retryMessage(decision: JobCreateRetryDecision): string | undefined {
  return decision.status === "blocked"
    ? jobCreateRetryBlockedMessage(decision)
    : undefined;
}

function projectedOrigin(url: string): string | undefined {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}
