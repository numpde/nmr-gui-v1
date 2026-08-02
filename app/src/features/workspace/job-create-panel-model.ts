import type { PrincipalRef } from "../../api/principal-ref";
import type { ProjectRef } from "../../api/project-ref";
import {
  jobCreateCanEdit,
  jobCreateDraft,
  jobCreateMessage,
  jobCreateRetryBlockedMessage,
  type JobCreateDraft,
  type JobCreateRetryDecision,
  type JobCreateWorkflow
} from "./job-create-workflow";
import {
  jobCreateObservationBlockedMessage,
  type JobCreateObservationDecision,
  type JobCreateObservationState
} from "./job-create-observation";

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

export type JobCreatePanelModel = Readonly<{
  workflow: JobCreateWorkflow;
  draft: JobCreateDraft;
  retry: JobCreateRetryDecision;
  observation: JobCreateObservationState;
  observationDecision: JobCreateObservationDecision;
  draftLocked: boolean;
  displayedProjectRef: ProjectRef | null;
  retryAllowed: boolean;
  observationStatus: string;
  statusMessage: string | undefined;
  busyCommand: string | null;
  recoveryOrigin: string | null;
  recoveryOriginMatches: boolean;
  recoveryActorMatches: boolean;
  canResumeTracking: boolean;
  openCreatedJobAllowed: boolean;
  start: JobCreateStartView;
}>;

export function jobCreateStartView(
  admission: Readonly<{
    status: "ready";
  }> | Readonly<{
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

function jobCreateCommandLabel(workflow: JobCreateWorkflow): string | null {
  if (workflow.tag !== "signing" && workflow.tag !== "awaiting-confirmation") {
    return null;
  }
  switch (workflow.resume.tag) {
    case "editing":
      return "Create job";
    case "rejected":
      return "Try same submission again";
    case "unconfirmed":
      return "Retry same submission";
  }
}

function observationStatus(
  observation: JobCreateObservationState,
  decision: JobCreateObservationDecision
): string {
  if (observation.status === "running") {
    return "Checking whether the Job exists. No submission will be sent.";
  }
  if (decision.status === "blocked") {
    return jobCreateObservationBlockedMessage(decision);
  }
  return observation.status === "not-visible" || observation.status === "failure"
    ? observation.message
    : "";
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
  const draft = jobCreateDraft(workflow);
  const recoveryOrigin = workflow.tag === "not-tracked"
    ? new URL(workflow.attempt.url).origin
    : null;
  const recoveryOriginMatches = recoveryOrigin === null ||
    recoveryOrigin === apiOrigin;
  const recoveryActorMatches = workflow.tag !== "not-tracked" ||
    workflow.attempt.actorRef === currentPrincipalRef;
  const statusMessage = retry.status === "blocked"
    ? jobCreateRetryBlockedMessage(retry)
    : workflow.tag === "editing" && start.status === "blocked"
      ? jobCreateStartBlockedMessage(start.reason)
      : jobCreateMessage(workflow);

  return Object.freeze({
    workflow,
    draft,
    retry,
    observation,
    observationDecision,
    draftLocked: !jobCreateCanEdit(workflow),
    displayedProjectRef: workflow.tag === "editing"
      ? selectedProjectRef
      : workflow.attempt.projectRef,
    retryAllowed: retry.status === "ready",
    observationStatus: observationStatus(observation, observationDecision),
    statusMessage,
    busyCommand: jobCreateCommandLabel(workflow),
    recoveryOrigin,
    recoveryOriginMatches,
    recoveryActorMatches,
    canResumeTracking: workflow.tag === "not-tracked" &&
      recoveryOriginMatches &&
      recoveryActorMatches &&
      !credentialImportOpen,
    openCreatedJobAllowed: workflow.tag === "committed" &&
      currentProjectRef === workflow.response.projectRef,
    start
  });
}
