import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { JobRef } from "../../api/job-ref";
import type { OperationRef } from "../../api/operation-ref";
import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";
import {
  jobCreateCanEdit,
  jobCreateDraft,
  jobCreateMessage,
  jobCreateRetryBlockedMessage,
  type JobCreateRetryDecision,
  type JobCreateWorkflow
} from "./job-create-workflow";
import {
  jobCreateObservationBlockedMessage,
  type JobCreateObservationDecision,
  type JobCreateObservationState
} from "./job-create-observation";
import { stateLabel } from "./state-display";

const INVALID_RECOVERY_MESSAGE =
  "This preserved submission has invalid API-origin information. Start a different submission.";

export type JobCreateStartBlockReason =
  | "credential-import"
  | "credential-required"
  | "project-loading"
  | "project-required"
  | "analysis-kind-required"
  | "workflow-unavailable";

export type JobCreateStartView =
  | Readonly<{ status: "ready" }>
  | Readonly<{
      status: "blocked";
      reason: JobCreateStartBlockReason;
    }>;

export type JobCreateDraftView = Readonly<{
  displayedProjectRef: ProjectRef | null;
  analysisKindRef: AnalysisKindRef | null;
  jobRef: JobRef | null;
  operationRef: OperationRef | null;
  description: string;
  specification: string;
  locked: boolean;
}>;

export type JobCreateUnconfirmedRecoveryView = Readonly<{
  statusMessage: string;
  checking: boolean;
  checkPending: boolean;
  canRetrySubmission: boolean;
  observationStatus: string;
}>;

type ProjectedOrigin =
  | Readonly<{ status: "valid"; origin: string }>
  | Readonly<{ status: "invalid" }>;

export type JobCreateEditingView = Readonly<{
  kind: "editing";
  start: JobCreateStartView;
  statusMessage: string | undefined;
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
  statusMessage: string;
  recovery: JobCreateUnconfirmedRecoveryView;
  focusStatus: boolean;
}>;

export type JobCreateNotTrackedView = Readonly<{
  kind: "not-tracked";
  statusMessage: string;
  checkBusy: boolean;
  checkEnabled: boolean;
  observationStatus: string;
  recoveryOrigin: ProjectedOrigin;
  actorRef: PrincipalRef;
  originMatches: boolean;
  actorMatches: boolean;
  canResumeTracking: boolean;
}>;

export type JobCreateRejectedView = Readonly<{
  kind: "rejected";
  statusMessage: string;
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
  statusMessage: string;
  openCreatedJobAllowed: boolean;
  result: JobCreateCommittedResultView;
}>;

export type JobCreateObservedResultView = Readonly<{
  projectRef: ProjectRef;
  analysisKindRef: AnalysisKindRef;
  state: string;
}>;

export type JobCreateObservedView = Readonly<{
  kind: "observed";
  statusMessage: string;
  result: JobCreateObservedResultView;
}>;

export type JobCreateCollisionView = Readonly<{
  kind: "collision";
  statusMessage: string;
}>;

export type JobCreatePanelMode =
  | JobCreateEditingView
  | JobCreateSigningView
  | JobCreateAwaitingView
  | JobCreateUnconfirmedView
  | JobCreateNotTrackedView
  | JobCreateRejectedView
  | JobCreateCommittedView
  | JobCreateObservedView
  | JobCreateCollisionView;

export type JobCreatePanelModel = Readonly<{
  draft: JobCreateDraftView;
  mode: JobCreatePanelMode;
}>;

export type JobCreatePanelModelInput = Readonly<{
  workflow: JobCreateWorkflow;
  retry: JobCreateRetryDecision;
  observation: JobCreateObservationState;
  observationDecision: JobCreateObservationDecision;
  start: JobCreateStartView;
  selectedProjectRef: ProjectRef | null;
  currentProjectRef: ProjectRef | null;
  apiOrigin: string;
  currentPrincipalRef: PrincipalRef | null;
  credentialImportOpen: boolean;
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
      return "Finish or cancel credential import before creating a Job.";
    case "credential-required":
      return "Import a signing credential under an HTTPS API origin before creating a Job.";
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
  observation,
  observationDecision,
  start,
  selectedProjectRef,
  currentProjectRef,
  apiOrigin,
  currentPrincipalRef,
  credentialImportOpen
}: JobCreatePanelModelInput): JobCreatePanelModel {
  const sourceDraft = jobCreateDraft(workflow);
  const draft = Object.freeze({
    displayedProjectRef: workflow.tag === "editing"
      ? selectedProjectRef
      : workflow.attempt.projectRef,
    analysisKindRef: sourceDraft.analysisKindRef,
    jobRef: sourceDraft.identity?.jobRef ?? null,
    operationRef: sourceDraft.identity?.operationRef ?? null,
    description: sourceDraft.description,
    specification: sourceDraft.specification,
    locked: !jobCreateCanEdit(workflow)
  });

  return Object.freeze({
    draft,
    mode: projectMode({
      workflow,
      retry,
      observation,
      observationDecision,
      start,
      currentProjectRef,
      apiOrigin,
      currentPrincipalRef,
      credentialImportOpen
    })
  });
}

function projectMode({
  workflow,
  retry,
  observation,
  observationDecision,
  start,
  currentProjectRef,
  apiOrigin,
  currentPrincipalRef,
  credentialImportOpen
}: Omit<JobCreatePanelModelInput, "selectedProjectRef">): JobCreatePanelMode {
  switch (workflow.tag) {
    case "editing":
      return Object.freeze({
        kind: "editing",
        start: copyStartView(start),
        statusMessage: start.status === "blocked"
          ? jobCreateStartBlockedMessage(start.reason)
          : jobCreateMessage(workflow)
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
      const origin = projectedOrigin(workflow.attempt.url);
      const invalid = origin.status === "invalid";
      const statusMessage = invalid
        ? INVALID_RECOVERY_MESSAGE
        : retryMessage(retry) ?? jobCreateMessage(workflow);
      return Object.freeze({
        kind: "unconfirmed",
        statusMessage,
        recovery: Object.freeze({
          statusMessage,
          checking: !invalid && observation.status === "running",
          checkPending: !invalid &&
            observation.status === "idle" &&
            observationDecision.status === "ready",
          canRetrySubmission: !invalid &&
            (observation.status === "not-visible" ||
              observation.status === "failure") &&
            retry.status === "ready",
          observationStatus: invalid
            ? ""
            : projectedObservationStatus(observation, observationDecision)
        }),
        focusStatus: invalid || retry.status === "blocked"
      });
    }
    case "not-tracked": {
      const recoveryOrigin = projectedOrigin(workflow.attempt.url);
      const valid = recoveryOrigin.status === "valid";
      const originMatches = valid && recoveryOrigin.origin === apiOrigin;
      const actorMatches = workflow.attempt.actorRef === currentPrincipalRef;
      return Object.freeze({
        kind: "not-tracked",
        statusMessage: valid
          ? jobCreateMessage(workflow)
          : INVALID_RECOVERY_MESSAGE,
        checkBusy: valid && observation.status === "running",
        checkEnabled: valid &&
          observation.status !== "running" &&
          observationDecision.status === "ready",
        observationStatus: valid
          ? projectedObservationStatus(observation, observationDecision)
          : "",
        recoveryOrigin,
        actorRef: workflow.attempt.actorRef,
        originMatches,
        actorMatches,
        canResumeTracking: valid &&
          originMatches &&
          actorMatches &&
          !credentialImportOpen
      });
    }
    case "rejected": {
      const valid = projectedOrigin(workflow.attempt.url).status === "valid";
      return Object.freeze({
        kind: "rejected",
        statusMessage: valid
          ? retryMessage(retry) ?? jobCreateMessage(workflow)
          : INVALID_RECOVERY_MESSAGE,
        retryAllowed: valid && retry.status === "ready",
        focusStatus: !valid || retry.status === "blocked"
      });
    }
    case "committed":
      return Object.freeze({
        kind: "committed",
        statusMessage: jobCreateMessage(workflow),
        openCreatedJobAllowed:
          currentProjectRef === workflow.response.projectRef,
        result: Object.freeze({
          replayed: workflow.response.replayed,
          httpStatus: workflow.httpStatus,
          jobRef: workflow.response.jobRef,
          projectRef: workflow.response.projectRef,
          analysisKindRef: workflow.response.analysisKindRef,
          specificationFingerprint:
            workflow.response.specificationFingerprint
        })
      });
    case "observed":
      return Object.freeze({
        kind: "observed",
        statusMessage: jobCreateMessage(workflow),
        result: Object.freeze({
          projectRef: workflow.snapshot.projectRef,
          analysisKindRef: workflow.snapshot.analysisKindRef,
          state: stateLabel(workflow.snapshot.state)
        })
      });
    case "collision":
      return Object.freeze({
        kind: "collision",
        statusMessage: jobCreateMessage(workflow)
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
    case "editing":
      return "Create job";
    case "rejected":
      return "Try same submission again";
    case "unconfirmed":
      return "Retry same submission";
  }
}

function projectedObservationStatus(
  observation: JobCreateObservationState,
  decision: JobCreateObservationDecision
): string {
  if (observation.status === "running") {
    return "Checking whether the Job exists. No submission will be sent.";
  }
  if (decision.status === "blocked") {
    return observationBlockedMessage(decision);
  }
  return observation.status === "not-visible" || observation.status === "failure"
    ? observation.message
    : "";
}

function retryMessage(decision: JobCreateRetryDecision): string | undefined {
  if (decision.status !== "blocked") return undefined;
  if (
    decision.reason === "api-origin" &&
    projectedOrigin(decision.workflow.attempt.url).status === "invalid"
  ) {
    return INVALID_RECOVERY_MESSAGE;
  }
  return jobCreateRetryBlockedMessage(decision);
}

function observationBlockedMessage(
  decision: Extract<JobCreateObservationDecision, { status: "blocked" }>
): string {
  if (
    decision.reason === "api-origin" &&
    projectedOrigin(decision.attempt.url).status === "invalid"
  ) {
    return INVALID_RECOVERY_MESSAGE;
  }
  return jobCreateObservationBlockedMessage(decision);
}

function projectedOrigin(value: string): ProjectedOrigin {
  try {
    return Object.freeze({ status: "valid", origin: new URL(value).origin });
  } catch {
    return Object.freeze({ status: "invalid" });
  }
}
