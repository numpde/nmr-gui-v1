import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { SignedRequestOwner } from "./request-lifetime";
import {
  type WorkspaceContextConsequence,
  type WorkspaceContextFollowUp,
  type WorkspaceContextTransitionPlan
} from "./workspace-context-transition";
import type {
  JobCreateIdentity,
  JobCreateEditingWorkflow,
  JobCreateScopeEditCandidate,
  JobCreateWorkflow
} from "./job-create-workflow";
import type { JobRequestScope } from "./job-request-scope";
import type { ProjectRequestScope } from "./project-request-scope";
import type { SelectedJob } from "./selected-job-state";

export type WorkspaceContextTransitionExecutorPorts = Readonly<{
  cancelMany: (owners: readonly SignedRequestOwner[]) => void;
  readCurrentProjectScope: () => ProjectRequestScope | undefined;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readCurrentJobCreateWorkflow: () => JobCreateWorkflow;
  createJobSubmissionIdentity: () => JobCreateIdentity;
  consequenceControllers: Readonly<{
    authenticationVerificationController: Readonly<{ reset: () => unknown }>;
    projectDirectoryController: Readonly<{ reset: () => unknown }>;
    analysisKindController: Readonly<{ reset: () => unknown }>;
    analysisProviderController: Readonly<{ reset: () => unknown }>;
    jobDirectoryController: Readonly<{ reset: () => unknown }>;
    jobProviderSelectionController: Readonly<{
      resetForContext: (
        reason: "credential-change" | "origin-change" | "project-change" | "job-change"
      ) => unknown;
    }>;
    jobDescriptionUpdateController: Readonly<{
      resetForContext: (
        reason: "credential-change" | "origin-change"
      ) => unknown;
      clearResolvedFeedback: () => unknown;
    }>;
    jobStateUpdateController: Readonly<{
      resetForContext: (
        reason: "credential-change" | "origin-change" | "project-change" | "job-change"
      ) => unknown;
    }>;
    analysisResultController: Readonly<{ reset: () => unknown }>;
    executionAttemptController: Readonly<{ reset: () => unknown }>;
    jobCancellationController: Readonly<{
      resetForContext: () => unknown;
      clearFeedbackOutsideScope: (scope: JobRequestScope | undefined) => unknown;
    }>;
    jobDeletionController: Readonly<{
      resetForContext: (
        reason: "credential-change" | "origin-change"
      ) => unknown;
      clearFeedbackOutsideScope: (
        scope: JobRequestScope | undefined
      ) => unknown;
    }>;
    jobCreateController: Readonly<{
      resetForContext: (
        reason: "credential-change" | "origin-change",
        createIdentity: () => JobCreateIdentity
      ) => unknown;
      ensureIdentity: (
        current: JobCreateEditingWorkflow,
        createIdentity: () => JobCreateIdentity
      ) => unknown;
      setAnalysisKind: (
        candidate: JobCreateScopeEditCandidate,
        analysisKindRef: AnalysisKindRef | null,
        createIdentity: () => JobCreateIdentity
      ) => unknown;
    }>;
  }>;
  followUps: Readonly<{
    refreshAnalysisKinds: (scope: ProjectRequestScope) => void;
    refreshJobs: (scope: ProjectRequestScope) => void;
    refreshSelectedAnalysisProviders: () => void;
    readSelectedJobDetails: (candidate: SelectedJob) => void;
    refreshSelectedJobAttempts: () => void;
    refreshSelectedJobResults: (scope: JobRequestScope) => void;
  }>;
}>;

export type WorkspaceContextTransitionExecutor = Readonly<{
  execute: (plan: WorkspaceContextTransitionPlan) => void;
}>;

function executeConsequence(
  consequence: WorkspaceContextConsequence,
  ports: WorkspaceContextTransitionExecutorPorts,
  createJobSubmissionIdentity: () => JobCreateIdentity
): void {
  if (consequence.kind === "reset-authentication-verification") {
    ports.consequenceControllers.authenticationVerificationController.reset();
    return;
  }
  if (consequence.kind === "reset-project-directory") {
    ports.consequenceControllers.projectDirectoryController.reset();
    return;
  }
  if (consequence.kind === "reset-analysis-kind-discovery") {
    ports.consequenceControllers.analysisKindController.reset();
    return;
  }
  if (consequence.kind === "reset-analysis-provider-discovery") {
    ports.consequenceControllers.analysisProviderController.reset();
    return;
  }
  if (consequence.kind === "reset-job-directory") {
    ports.consequenceControllers.jobDirectoryController.reset();
    return;
  }
  if (consequence.kind === "reset-job-provider-selection") {
    ports.consequenceControllers.jobProviderSelectionController.resetForContext(consequence.reason);
    return;
  }
  if (consequence.kind === "reset-job-description-update") {
    ports.consequenceControllers.jobDescriptionUpdateController.resetForContext(consequence.reason);
    return;
  }
  if (consequence.kind === "clear-resolved-job-description-update") {
    ports.consequenceControllers.jobDescriptionUpdateController.clearResolvedFeedback();
    return;
  }
  if (consequence.kind === "reset-job-state-update") {
    ports.consequenceControllers.jobStateUpdateController.resetForContext(
      consequence.reason
    );
    return;
  }
  if (consequence.kind === "reset-analysis-results") {
    ports.consequenceControllers.analysisResultController.reset();
    return;
  }
  if (consequence.kind === "reset-execution-attempts") {
    ports.consequenceControllers.executionAttemptController.reset();
    return;
  }
  if (consequence.kind === "reset-job-cancellation") {
    ports.consequenceControllers.jobCancellationController.resetForContext();
    return;
  }
  if (consequence.kind === "clear-job-cancellation-feedback-outside-current-scope") {
    ports.consequenceControllers.jobCancellationController.clearFeedbackOutsideScope(
      ports.readCurrentJobScope()
    );
    return;
  }
  if (consequence.kind === "reset-job-deletion") {
    ports.consequenceControllers.jobDeletionController.resetForContext(
      consequence.reason
    );
    return;
  }
  if (consequence.kind === "clear-job-deletion-feedback-outside-current-scope") {
    ports.consequenceControllers.jobDeletionController.clearFeedbackOutsideScope(
      ports.readCurrentJobScope()
    );
    return;
  }
  if (consequence.kind === "reset-job-create") {
    ports.consequenceControllers.jobCreateController.resetForContext(
      consequence.reason,
      createJobSubmissionIdentity
    );
    return;
  }
  if (consequence.kind === "ensure-job-create-identity-if-editing") {
    const current = ports.readCurrentJobCreateWorkflow();
    if (current.tag === "editing") {
      ports.consequenceControllers.jobCreateController.ensureIdentity(
        current,
        createJobSubmissionIdentity
      );
    }
    return;
  }
  if (consequence.kind === "set-job-create-analysis-kind") {
    ports.consequenceControllers.jobCreateController.setAnalysisKind(
      consequence.candidate,
      consequence.analysisKindRef,
      createJobSubmissionIdentity
    );
  }
}

function executeFollowUps(
  followUps: readonly WorkspaceContextFollowUp[],
  followUpPorts: WorkspaceContextTransitionExecutorPorts["followUps"],
  scopes: Readonly<{
    project: ProjectRequestScope | undefined;
    job: JobRequestScope | undefined;
  }>
): void {
  for (const followUp of followUps) {
    if (followUp.kind === "refresh-analysis-kinds") {
      if (scopes.project !== undefined) {
        followUpPorts.refreshAnalysisKinds(scopes.project);
      }
      continue;
    }
    if (followUp.kind === "refresh-jobs") {
      if (scopes.project !== undefined) {
        followUpPorts.refreshJobs(scopes.project);
      }
      continue;
    }
    if (followUp.kind === "refresh-selected-analysis-providers") {
      followUpPorts.refreshSelectedAnalysisProviders();
      continue;
    }
    if (followUp.kind === "read-selected-job-detail") {
      followUpPorts.readSelectedJobDetails(followUp.candidate);
      continue;
    }
    if (followUp.kind === "refresh-selected-job-attempts") {
      followUpPorts.refreshSelectedJobAttempts();
      continue;
    }
    if (followUp.kind === "refresh-selected-job-results") {
      if (scopes.job !== undefined) {
        followUpPorts.refreshSelectedJobResults(scopes.job);
      }
    }
  }
}

export function createWorkspaceContextTransitionExecutor(
  ports: WorkspaceContextTransitionExecutorPorts
): WorkspaceContextTransitionExecutor {
  function scopeForFollowUp(followUp: WorkspaceContextFollowUp): "project" | "job" | undefined {
    if (
      followUp.kind === "read-selected-job-detail" ||
      followUp.kind === "refresh-selected-analysis-providers" ||
      followUp.kind === "refresh-selected-job-attempts"
    ) return undefined;
    if (followUp.kind === "refresh-selected-job-results") return "job";
    return "project";
  }

  function execute(plan: WorkspaceContextTransitionPlan): void {
    if (plan.transition === null) {
      return;
    }

    if (plan.requestOwners.length > 0) {
      ports.cancelMany(plan.requestOwners);
    }

    for (const consequence of plan.consequences) {
      executeConsequence(
        consequence,
        ports,
        ports.createJobSubmissionIdentity
      );
    }

    const needProjectScope = plan.followUps.some((followUp) => scopeForFollowUp(followUp) === "project");
    const needJobScope = plan.followUps.some((followUp) => scopeForFollowUp(followUp) === "job");
    const scopes = {
      project: needProjectScope ? ports.readCurrentProjectScope() : undefined,
      job: needJobScope ? ports.readCurrentJobScope() : undefined
    };

    executeFollowUps(plan.followUps, ports.followUps, scopes);
  }

  return Object.freeze({ execute });
}
