import type { UploadTransferState } from "./upload-transfer-state";
import type { AutomaticEffectChain } from "./automatic-effect-chain";
import type { UploadDeletionRecovery } from "./upload-deletion-state";
import type { UploadDescriptionState } from "./upload-description-state";
import type { JobDescriptionUpdateState } from "./job-description-update-state";
import { jobCreateCanChangeScope, jobCreateMessage, jobCreateSelectionAuthority } from "./job-create-workflow";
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
import type { SelectedJob } from "./selected-job-state";
import { jobOutcomeMessage, jobSubmissionOutcomeMessage, uploadOutcomeMessage } from "./operation-outcome-presentation";

export type WorkspaceContextTransitionExecutorPorts = Readonly<{
  reportIssue: (message: string) => void;
  cancelMany: (owners: readonly SignedRequestOwner[], isCurrent?: () => boolean) => void;
  readCurrentJobScope: () => JobRequestScope | undefined;
  readCurrentJobCreateWorkflow: () => JobCreateWorkflow;
  createJobSubmissionIdentity: () => JobCreateIdentity;
  consequenceControllers: Readonly<{
    jobUploadSetController: Readonly<{ resetForContext: () => void }>;
    uploadTransferController: Readonly<{ read: () => UploadTransferState; interrupt: () => void }>;
    uploadDeletionController: Readonly<{ interrupt: () => UploadDeletionRecovery | undefined }>;
    uploadDescriptionController: Readonly<{ read: () => UploadDescriptionState; resetForContext: () => void }>;
    uploadDownloadController: Readonly<{ interrupt: () => void }>;
    projectUsageController: Readonly<{ reset: () => void }>;
    selectedUploadController: Readonly<{ reset: () => void }>;
    uploadDirectoryController: Readonly<{ reset: () => unknown }>;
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
      read: () => JobDescriptionUpdateState;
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
        createIdentity: () => JobCreateIdentity,
        options: Readonly<{ discardUserDraft: boolean }>
      ) => unknown;
      ensureIdentity: (
        current: JobCreateEditingWorkflow,
        createIdentity: () => JobCreateIdentity
      ) => unknown;
      setAnalysisKind: (
        candidate: JobCreateScopeEditCandidate,
        analysisKindRef: AnalysisKindRef | null,
        createIdentity: () => JobCreateIdentity
      ) => JobCreateEditingWorkflow | undefined;
    }>;
  }>;
  followUps: Readonly<{
    refreshUploads: () => void;
    refreshAnalysisKinds: () => void;
    refreshJobs: (chain?: AutomaticEffectChain) => void;
    refreshSelectedAnalysisProviders: () => void;
    loadSelectedJob: (candidate: SelectedJob | null, chain?: AutomaticEffectChain) => void;
  }>;
}>;

export type WorkspaceContextTransitionExecutor = Readonly<{
  execute: (plan: WorkspaceContextTransitionPlan, chain?: AutomaticEffectChain) => void;
  executeAnalysisKind: (plan: WorkspaceContextTransitionPlan, chain?: AutomaticEffectChain) => void;
  executeAnalysisProvider: (plan: WorkspaceContextTransitionPlan, selection: object, chain?: AutomaticEffectChain) => void;
}>;

function executeConsequence(
  consequence: WorkspaceContextConsequence,
  ports: WorkspaceContextTransitionExecutorPorts,
  createJobSubmissionIdentity: () => JobCreateIdentity
): JobCreateEditingWorkflow | undefined {
  if (consequence.kind === "reset-authentication-verification") {
    ports.consequenceControllers.authenticationVerificationController.reset();
    return;
  }
  if (consequence.kind === "reset-job-upload-set") {
    ports.consequenceControllers.jobUploadSetController.resetForContext();
    return;
  }
  if (consequence.kind === "reset-upload-description") {
    const controller = ports.consequenceControllers.uploadDescriptionController;
    const before = controller.read();
    controller.resetForContext();
    const after = controller.read();
    if (before.status === "running" && after.status === "unconfirmed") {
      ports.reportIssue(uploadOutcomeMessage(before.target.uploadRef, after.message));
    }
    return;
  }
  if (consequence.kind === "interrupt-upload-download") {
    ports.consequenceControllers.uploadDownloadController.interrupt();
    return;
  }
  if (consequence.kind === "reset-project-usage") {
    ports.consequenceControllers.projectUsageController.reset();
    return;
  }
  if (consequence.kind === "reset-selected-upload") {
    ports.consequenceControllers.selectedUploadController.reset();
    return;
  }
  if (consequence.kind === "reset-upload-directory") {
    ports.consequenceControllers.uploadDirectoryController.reset();
    return;
  }
  if (consequence.kind === "interrupt-upload-deletion") {
    const recovery = ports.consequenceControllers.uploadDeletionController.interrupt();
    if (recovery !== undefined) ports.reportIssue(uploadOutcomeMessage(recovery.target.upload.uploadRef, recovery.message));
    return;
  }
  if (consequence.kind === "interrupt-upload-transfer") {
    const controller = ports.consequenceControllers.uploadTransferController;
    const before = controller.read();
    controller.interrupt();
    const after = controller.read();
    if (before.status === "running" && after.status === "recovery") {
      const target = before.step.kind === "reserve"
        ? `Upload ${before.transfer.file.name} in Project ${before.transfer.scope.projectRef}`
        : `Upload ${before.step.upload.uploadRef}`;
      ports.reportIssue(`${target}: ${after.failure.message}`);
    }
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
    const controller = ports.consequenceControllers.jobDescriptionUpdateController;
    const before = controller.read();
    controller.resetForContext(consequence.reason);
    const after = controller.read();
    if (before.status === "running" && after.status === "unconfirmed") {
      ports.reportIssue(jobOutcomeMessage(after.jobRef, after.message));
    }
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
    const before = ports.readCurrentJobCreateWorkflow();
    ports.consequenceControllers.jobCreateController.resetForContext(
      consequence.reason,
      createJobSubmissionIdentity,
      { discardUserDraft: consequence.discardUserDraft }
    );
    const after = ports.readCurrentJobCreateWorkflow();
    if (before.tag === "awaiting-confirmation" && after.tag === "unconfirmed") {
      ports.reportIssue(jobSubmissionOutcomeMessage(after.attempt.projectRef, jobCreateMessage(after)));
    }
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
    return ports.consequenceControllers.jobCreateController.setAnalysisKind(
      consequence.candidate,
      consequence.analysisKindRef,
      createJobSubmissionIdentity
    );
  }
  return undefined;
}

function executeFollowUps(
  followUps: readonly WorkspaceContextFollowUp[],
  ports: WorkspaceContextTransitionExecutorPorts,
  chain?: AutomaticEffectChain,
  authority?: () => boolean
): void {
  const followUpPorts = ports.followUps;
  for (const followUp of followUps) {
    if ((chain !== undefined && !chain.scopeIsCurrent()) || (authority !== undefined && !authority())) return;
    if (followUp.kind === "refresh-analysis-kinds") {
      followUpPorts.refreshAnalysisKinds();
      continue;
    }
    if (followUp.kind === "refresh-uploads") {
      followUpPorts.refreshUploads();
      continue;
    }
    if (followUp.kind === "refresh-jobs") {
      followUpPorts.refreshJobs(chain);
      continue;
    }
    if (followUp.kind === "refresh-selected-analysis-providers") {
      followUpPorts.refreshSelectedAnalysisProviders();
      continue;
    }
    followUpPorts.loadSelectedJob(followUp.candidate, chain);
  }
}

export function createWorkspaceContextTransitionExecutor(
  ports: WorkspaceContextTransitionExecutorPorts
): WorkspaceContextTransitionExecutor {
  function executeTransition(plan: WorkspaceContextTransitionPlan, chain?: AutomaticEffectChain, kindSelection?: object): void {
    let selection = kindSelection;
    const isCurrent = () => {
      if (chain !== undefined && !chain.scopeIsCurrent()) return false;
      if (selection === undefined) return true;
      const workflow = ports.readCurrentJobCreateWorkflow();
      return jobCreateCanChangeScope(workflow) && jobCreateSelectionAuthority(workflow) === selection;
    };
    if (!isCurrent()) return;
    if (plan.requestOwners.length > 0) {
      if (chain === undefined && selection === undefined) ports.cancelMany(plan.requestOwners);
      else ports.cancelMany(plan.requestOwners, isCurrent);
    }

    for (const consequence of plan.consequences) {
      if (!isCurrent()) return;
      let currentConsequence = consequence;
      if (selection !== undefined && consequence.kind === "set-job-create-analysis-kind") {
        const current = ports.readCurrentJobCreateWorkflow();
        if (!jobCreateCanChangeScope(current)) return;
        currentConsequence = { ...consequence, candidate: current };
      }
      const accepted = executeConsequence(
        currentConsequence,
        ports,
        ports.createJobSubmissionIdentity
      );
      if (selection !== undefined && consequence.kind === "set-job-create-analysis-kind") {
        if (accepted === undefined) return;
        selection = jobCreateSelectionAuthority(accepted);
      }
    }

    executeFollowUps(plan.followUps, ports, chain, selection === undefined ? undefined : isCurrent);
  }

  function execute(plan: WorkspaceContextTransitionPlan, chain?: AutomaticEffectChain): void {
    executeTransition(plan, chain);
  }

  function executeAnalysisKind(plan: WorkspaceContextTransitionPlan, chain?: AutomaticEffectChain): void {
    const change = plan.consequences.find(consequence => consequence.kind === "set-job-create-analysis-kind");
    if (change?.kind !== "set-job-create-analysis-kind") return;
    executeTransition(plan, chain, jobCreateSelectionAuthority(change.candidate));
  }

  function executeAnalysisProvider(plan: WorkspaceContextTransitionPlan, selection: object, chain?: AutomaticEffectChain): void {
    executeTransition(plan, chain, selection);
  }

  return Object.freeze({ execute, executeAnalysisKind, executeAnalysisProvider });
}
