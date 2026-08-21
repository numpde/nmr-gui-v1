import type { AnalysisResultRef } from "../../api/analysis-result-ref";
import type { AnalysisProviderListItem } from "../../api/analysis-provider-list";
import type { ProviderRef } from "../../api/provider-ref";
import type { SelectedJob, SelectedJobResourceSelection, SelectedJobState } from "./selected-job-state";
import type { ExecutionAttemptListState } from "./execution-attempt-list-state";
import type { JobDescriptionUpdateState, JobDescriptionUpdateTarget } from "./job-description-update-workflow";
import type { JobCancellationPanelModelInput } from "./job-cancellation-panel-model";
import type { JobProviderSelectionWorkflow } from "./job-provider-selection-workflow";
import type { JobCancellationTarget } from "./job-cancellation-admission";
import type {
  JobCreateAwaitingWorkflow,
  JobCreateSigningWorkflow,
  JobCreateWorkflow
} from "./job-create-workflow";
import type { DeveloperRequestHistoryEntry } from "../../diagnostics/developer-request-ledger";
import type { DeveloperSnapshot } from "./developer-request-evidence";
import type { JobProviderSelectionPanelProps } from "./JobProviderSelectionPanel";
import type { JobCancellationPanelProps } from "./JobCancellationPanel";
import type { SelectedJobDetailsPanelProps } from "./SelectedJobDetailsPanel";
import type { ExecutionAttemptsPanelProps } from "./ExecutionAttemptsPanel";
import type { AnalysisResultsPanelProps } from "./AnalysisResultsPanel";
import type { AnalysisResultsPanelModelInput } from "./analysis-results-panel-model";
import type { SelectedJobDetailsPanelModelInput } from "./selected-job-details-panel-model";
import type { JobCreatePanelActions } from "./JobCreatePanel";
import { ProjectScopePanel } from "./ProjectScopePanel";
import { projectScopePanelModel, type ProjectScopePanelModelInput } from "./project-scope-panel-model";
import { JobCreatePanel } from "./JobCreatePanel";
import { jobCreatePanelModel, type JobCreatePanelModelInput } from "./job-create-panel-model";
import { AnalysisProviderDirectoryPanel } from "./AnalysisProviderDirectoryPanel";
import { analysisProviderDirectoryPanelModel, type AnalysisProviderDirectoryPanelModelInput } from "./analysis-provider-directory-panel-model";
import { JobListPanel } from "./JobListPanel";
import { jobListPanelModel, type JobListPanelModelInput } from "./job-list-panel-model";
import { SelectedJobDetailsPanel } from "./SelectedJobDetailsPanel";
import { selectedJobDetailsPanelModel } from "./selected-job-details-panel-model";
import { JobCancellationPanel } from "./JobCancellationPanel";
import { JobDeletionPanel } from "./JobDeletionPanel";
import { JobStateUpdatePanel } from "./JobStateUpdatePanel";
import type {
  JobStateUpdateDismissible,
  JobStateUpdatePreparing,
  JobStateUpdateRunning,
  JobStateUpdateState
} from "./job-state-update-workflow";
import { jobCancellationPanelModel } from "./job-cancellation-panel-model";
import { JobProviderSelectionPanel } from "./JobProviderSelectionPanel";
import { jobProviderSelectionPanelModel } from "./job-provider-selection-panel-model";
import { ExecutionAttemptsPanel } from "./ExecutionAttemptsPanel";
import { executionAttemptsPanelModel } from "./execution-attempts-panel-model";
import { AnalysisResultsPanel } from "./AnalysisResultsPanel";
import { analysisResultsPanelModel } from "./analysis-results-panel-model";
import { DeveloperDetailsPanel } from "./DeveloperDetailsPanel";
import { developerDetailsPanelModel } from "./developer-details-panel-model";
import { type JobCreateEditingWorkflow } from "./job-create-workflow";
import { type JobCancellationPreparing, type JobCancellationRunning, type JobCancellationNotTracked } from "./job-cancellation-workflow";

type ReadyToEdit = Extract<JobProviderSelectionWorkflow, { status: "ready" | "committed" | "rejected" | "observed" }>;
type Draft = Extract<JobProviderSelectionWorkflow, { status: "draft" }>;
type Preview = Extract<JobProviderSelectionWorkflow, { status: "preview-replace" | "preview-clear" }>;
type CancelableEdit = Draft | Preview | Extract<JobProviderSelectionWorkflow, { status: "preparation-failed" }>;
type JobCreateUserEditCandidate = Extract<JobCreateWorkflow, { tag: "editing" | "rejected" }>;
type JobCreateRetryCandidate = Extract<JobCreateWorkflow, { tag: "rejected" | "unconfirmed" }>;
type JobCreateStartNewCandidate = Extract<JobCreateWorkflow, { tag: "committed" }>;
type JobDescriptionUpdatePreparing = Extract<JobDescriptionUpdateState, { status: "preparing" }>;
type JobDescriptionUpdateStartCandidate = Extract<JobDescriptionUpdateState, { status: "idle" | "saved" | "observed" | "invalid" | "unconfirmed" }>;
type JobDescriptionUpdateUnconfirmed = Extract<JobDescriptionUpdateState, { status: "unconfirmed" }>;
type JobDescriptionUpdateNotTracked = Extract<JobDescriptionUpdateState, { status: "not-tracked" }>;
type JobCancellationState = JobCancellationPanelModelInput["state"];

export type WorkspaceProjectionSnapshot = Readonly<{
  signingReadiness: "credential-required" | "https-required" | "ready";
  projectScope: ProjectScopePanelModelInput;
  jobCreate: JobCreatePanelModelInput;
  analysisProvider: AnalysisProviderDirectoryPanelModelInput;
  jobList: JobListPanelModelInput;
  jobScoped: Readonly<{
    selectedJob: SelectedJobState;
    selectedJobRead: SelectedJobDetailsPanelModelInput["detailRead"];
    descriptionUpdate: JobDescriptionUpdateState;
    descriptionTarget: JobDescriptionUpdateTarget | null;
    descriptionUpdateBlocked: boolean;
    currentJobScope: import("./job-request-scope").JobRequestScope | undefined;
    cancellation: WorkspaceCancellationProjectionSnapshot;
    deletion: import("./job-deletion-state").JobDeletionState;
    stateUpdate: JobStateUpdateState;
    providerSelection: Readonly<{
      state: import("./job-provider-selection-panel-model").JobProviderSelectionPanelModelInput["state"];
      availableProviders: readonly AnalysisProviderListItem[];
    }>;
    executionAttempts: ExecutionAttemptListState;
    analysisResults: AnalysisResultsPanelModelInput["state"];
  }>;
  developerRequestHistory: readonly DeveloperRequestHistoryEntry<DeveloperSnapshot>[];
}>;

export type WorkspaceCancellationProjectionSnapshot = Readonly<{
  state: JobCancellationPanelModelInput["state"];
  target: JobCancellationTarget | undefined;
  confirmationAllowed: boolean;
  retryBlock: JobCancellationPanelModelInput["retryBlock"];
  observation: JobCancellationPanelModelInput["observation"];
  currentApiOrigin: string;
  currentPrincipalRef: import("../../api/principal-ref").PrincipalRef | null;
  credentialImportOpen: boolean;
}>;

export type WorkspaceProjectionCommands = Readonly<{
  projectScope: Readonly<{
    refreshProjects: () => void;
    continueProjects: () => void;
    selectProject: (projectRef: import("../../api/project-ref").ProjectRef | null) => void;
    refreshAnalysisKinds: () => void;
    continueAnalysisKinds: () => void;
    selectAnalysisKind: (analysisKindRef: import("../../api/analysis-kind-ref").AnalysisKindRef | null) => void;
  }>;
  analysisProvider: Readonly<{
    refresh: () => void;
    continue: () => void;
  }>;
  jobList: Readonly<{
    refresh: () => void;
    continue: () => void;
    select: (jobRef: import("../../api/job-ref").JobRef) => void;
  }>;
  jobCreate: Readonly<{
    editDescription: (candidate: JobCreateUserEditCandidate, value: string) => void;
    editSpecification: (candidate: JobCreateUserEditCandidate, value: string) => void;
    retry: (candidate: JobCreateRetryCandidate) => void;
    cancelPreparation: (candidate: JobCreateSigningWorkflow) => void;
    stopWaiting: (candidate: JobCreateAwaitingWorkflow) => void;
    startNew: (candidate: JobCreateStartNewCandidate) => void;
    openCommitted: (candidate: Extract<JobCreateWorkflow, { tag: "committed" }>) => boolean;
    submit: (candidate: JobCreateEditingWorkflow) => void;
  }>;
  selectedJob: Readonly<{
    saveDescription: (selected: SelectedJob, update: JobDescriptionUpdateStartCandidate, value: string) => void;
    cancelPreparation: (candidate: JobDescriptionUpdatePreparing) => void;
    pauseRecovery: (candidate: JobDescriptionUpdateUnconfirmed) => void;
    resumeRecovery: (candidate: JobDescriptionUpdateNotTracked) => void;
    discardRecovery: (candidate: JobDescriptionUpdateNotTracked) => void;
    readSpecification: (candidate: SelectedJob) => void;
    refresh: (candidate: SelectedJob) => void;
  }>;
  stateUpdate: Readonly<{
    update: (candidate: SelectedJob, desiredState: import("../../api/job-state").JobAdmissionState) => void;
    cancelPreparation: (candidate: JobStateUpdatePreparing) => boolean;
    stopWaiting: (candidate: JobStateUpdateRunning) => boolean;
    discard: (candidate: JobStateUpdateDismissible) => boolean;
  }>;
  deletion: Readonly<{
    delete: (candidate: SelectedJob) => void;
    retry: (candidate: import("./job-deletion-state").JobDeletionUnconfirmed) => void;
    cancelPreparation: (candidate: import("./job-deletion-state").JobDeletionPreparing) => void;
    stopWaiting: (candidate: import("./job-deletion-state").JobDeletionRunning) => void;
    discardRecovery: (candidate: import("./job-deletion-state").JobDeletionUnconfirmed) => void;
  }>;
  cancellation: Readonly<{
    begin: (target: JobCancellationTarget) => boolean;
    keep: (candidate: JobCancellationState) => boolean;
    confirm: (candidate: JobCancellationState) => boolean;
    retry: (candidate: JobCancellationState) => boolean;
    cancelPreparation: (candidate: JobCancellationPreparing) => boolean;
    stopWaiting: (candidate: JobCancellationRunning) => boolean;
    pause: (candidate: JobCancellationState) => boolean;
    acceptObserved: (candidate: JobCancellationState) => boolean;
    resume: (candidate: JobCancellationState) => boolean;
    discard: (candidate: JobCancellationNotTracked) => boolean;
  }>;
  providerSelection: Readonly<{
    read: () => void;
    beginEdit: (candidate: ReadyToEdit) => void;
    toggle: (candidate: Draft, providerRef: ProviderRef, selected: boolean) => void;
    clear: (candidate: Draft) => void;
    preview: (candidate: Draft) => void;
    cancel: (candidate: CancelableEdit) => void;
    confirm: (candidate: Preview) => void;
  }>;
  executionAttempts: Readonly<{ refresh: () => void; continue: () => void }>;
  analysisResults: Readonly<{
    refresh: () => void;
    continue: () => void;
    open: (ref: AnalysisResultRef) => void;
    retryRead: () => void;
  }>;
}>;

export type WorkspaceProjectionProps = Readonly<{
  snapshot: WorkspaceProjectionSnapshot;
  commands: WorkspaceProjectionCommands;
}>;

export function WorkspaceProjection({ snapshot, commands }: WorkspaceProjectionProps) {
  if (snapshot.signingReadiness === "credential-required") return null;
  if (snapshot.signingReadiness === "https-required") {
    return <p role="alert">Signed requests require an HTTPS API origin.</p>;
  }

  const project = snapshot.projectScope;
  const jobCreate = snapshot.jobCreate.workflow;
  const currentJobScope = snapshot.jobScoped.currentJobScope;
  const projectScopePanel = {
    model: projectScopePanelModel(project),
    actions: {
      onRefreshProjects: commands.projectScope.refreshProjects,
      onContinueProjects: commands.projectScope.continueProjects,
      onSelectProject: commands.projectScope.selectProject,
      onRefreshAnalysisKinds: commands.projectScope.refreshAnalysisKinds,
      onContinueAnalysisKinds: commands.projectScope.continueAnalysisKinds,
      onSelectAnalysisKind: commands.projectScope.selectAnalysisKind
    }
  };
  const jobCreatePanel: Readonly<{ model: ReturnType<typeof jobCreatePanelModel>; actions: JobCreatePanelActions }> = {
    model: jobCreatePanelModel(snapshot.jobCreate),
    actions: {
      onDescriptionChange: (value) => {
        if (jobCreate.tag === "editing" || jobCreate.tag === "rejected") commands.jobCreate.editDescription(jobCreate, value);
      },
      onSpecificationChange: (value) => {
        if (jobCreate.tag === "editing" || jobCreate.tag === "rejected") commands.jobCreate.editSpecification(jobCreate, value);
      },
      onRetrySameSubmission: () => {
        if (jobCreate.tag === "rejected" || jobCreate.tag === "unconfirmed") commands.jobCreate.retry(jobCreate);
      },
      onCancelPreparation: () => { if (jobCreate.tag === "signing") commands.jobCreate.cancelPreparation(jobCreate); },
      onStopWaiting: () => { if (jobCreate.tag === "awaiting-confirmation") commands.jobCreate.stopWaiting(jobCreate); },
      onStartNewSubmission: () => { if (jobCreate.tag === "committed") commands.jobCreate.startNew(jobCreate); },
      onOpenCreatedJob: () => { if (jobCreate.tag === "committed") commands.jobCreate.openCommitted(jobCreate); },
      onSubmit: () => { if (jobCreate.tag === "editing") commands.jobCreate.submit(jobCreate); }
    }
  };
  const analysisProviderPanel = {
    model: analysisProviderDirectoryPanelModel(snapshot.analysisProvider),
    actions: {
      onRefresh: commands.analysisProvider.refresh,
      onContinue: commands.analysisProvider.continue
    }
  };
  const jobListPanel = {
    model: jobListPanelModel(snapshot.jobList),
    actions: {
      onRefresh: commands.jobList.refresh,
      onContinue: commands.jobList.continue,
      onSelect: commands.jobList.select
    }
  };
  const selectedJob = snapshot.jobScoped.selectedJob;
  const selectedJobDescription = selectedJob?.observation === "conflicted"
    ? undefined
    : selectedJob?.snapshot.description;
  const selectedResource: SelectedJobResourceSelection = selectedJob?.observation === "conflicted"
    ? { identityConflictJobRef: selectedJob.target.selection }
    : currentJobScope === undefined ? {} : { currentJobScope };
  const selectedJobDetailsPanel: SelectedJobDetailsPanelProps = {
    model: selectedJobDetailsPanelModel({
      selectedJob,
      detailRead: snapshot.jobScoped.selectedJobRead,
      descriptionUpdate: snapshot.jobScoped.descriptionUpdate,
      descriptionTarget: snapshot.jobScoped.descriptionTarget,
      descriptionUpdateBlocked: snapshot.jobScoped.descriptionUpdateBlocked
    }),
    actions: {
      onSaveDescription: (value) => {
        const update = snapshot.jobScoped.descriptionUpdate;
        if (
          selectedJob !== undefined &&
          (update.status === "idle" || update.status === "saved" ||
            update.status === "observed" || update.status === "invalid" ||
            update.status === "unconfirmed")
        ) commands.selectedJob.saveDescription(selectedJob, update, value);
      },
      onCancelDescriptionPreparation: () => { if (snapshot.jobScoped.descriptionUpdate.status === "preparing") commands.selectedJob.cancelPreparation(snapshot.jobScoped.descriptionUpdate); },
      onPauseDescriptionRecovery: () => { if (snapshot.jobScoped.descriptionUpdate.status === "unconfirmed") commands.selectedJob.pauseRecovery(snapshot.jobScoped.descriptionUpdate); },
      onResumeDescriptionRecovery: () => { if (snapshot.jobScoped.descriptionUpdate.status === "not-tracked") commands.selectedJob.resumeRecovery(snapshot.jobScoped.descriptionUpdate); },
      onDiscardDescriptionRecovery: () => { if (snapshot.jobScoped.descriptionUpdate.status === "not-tracked") commands.selectedJob.discardRecovery(snapshot.jobScoped.descriptionUpdate); },
      onReadSpecification: () => { if (selectedJob !== undefined) commands.selectedJob.readSpecification(selectedJob); }
    }
  };
  const cancellation = snapshot.jobScoped.cancellation;
  const cancellationState = cancellation.state;
  const { target, ...cancellationInput } = cancellation;
  const jobCancellationPanel: JobCancellationPanelProps = {
    model: jobCancellationPanelModel({
      ...cancellationInput,
      selectedJob,
      state: cancellationState,
      beginAvailable: target !== undefined
    }),
    actions: {
      onBegin: () => target === undefined ? false : commands.cancellation.begin(target),
      onKeep: () => cancellationState.status === "confirming" ? commands.cancellation.keep(cancellationState) : false,
      onConfirm: () => cancellationState.status === "confirming" ? commands.cancellation.confirm(cancellationState) : false,
      onRetry: () => cancellationState.status === "unconfirmed" ? commands.cancellation.retry(cancellationState) : false,
      onCancelPreparation: () => cancellationState.status === "preparing" ? commands.cancellation.cancelPreparation(cancellationState) : false,
      onStopWaiting: () => cancellationState.status === "running" ? commands.cancellation.stopWaiting(cancellationState) : false,
      onPauseRecovery: () => cancellationState.status === "unconfirmed" ? commands.cancellation.pause(cancellationState) : false,
      onAcceptObservedCancellation: () => cancellationState.status === "unconfirmed" ? commands.cancellation.acceptObserved(cancellationState) : false,
      onResumeRecovery: () => cancellationState.status === "not-tracked" ? commands.cancellation.resume(cancellationState) : false,
      onDiscardRecovery: () => cancellationState.status === "not-tracked" ? commands.cancellation.discard(cancellationState) : false
    }
  };
  const providerWorkflow = snapshot.jobScoped.providerSelection.state.workflow;
  const providerPanel: JobProviderSelectionPanelProps = {
    model: jobProviderSelectionPanelModel({
      state: snapshot.jobScoped.providerSelection.state,
      selection: selectedResource,
      availableProviders: snapshot.jobScoped.providerSelection.availableProviders,
      jobDescription: selectedJobDescription
    }),
    actions: {
      onRead: commands.providerSelection.read,
      onBeginEdit: () => { if (providerWorkflow.status === "ready" || providerWorkflow.status === "committed" || providerWorkflow.status === "rejected" || providerWorkflow.status === "observed") commands.providerSelection.beginEdit(providerWorkflow); },
      onToggleProvider: (ref, selected) => { if (providerWorkflow.status === "draft") commands.providerSelection.toggle(providerWorkflow, ref, selected); },
      onClearDraft: () => { if (providerWorkflow.status === "draft") commands.providerSelection.clear(providerWorkflow); },
      onPreview: () => { if (providerWorkflow.status === "draft") commands.providerSelection.preview(providerWorkflow); },
      onCancelEdit: () => { if (providerWorkflow.status === "draft" || providerWorkflow.status === "preview-replace" || providerWorkflow.status === "preview-clear" || providerWorkflow.status === "preparation-failed") commands.providerSelection.cancel(providerWorkflow); },
      onConfirm: () => { if (providerWorkflow.status === "preview-replace" || providerWorkflow.status === "preview-clear") commands.providerSelection.confirm(providerWorkflow); }
    }
  };
  const executionPanel: ExecutionAttemptsPanelProps = {
    model: executionAttemptsPanelModel({
      state: snapshot.jobScoped.executionAttempts,
      selection: selectedResource,
      jobDescription: selectedJobDescription
    }),
    actions: {
      onRefresh: commands.executionAttempts.refresh,
      onContinue: commands.executionAttempts.continue
    }
  };
  const resultsPanel: AnalysisResultsPanelProps = {
    model: analysisResultsPanelModel({
      state: snapshot.jobScoped.analysisResults,
      selection: selectedResource,
      jobDescription: selectedJobDescription
    }),
    actions: {
      onRefresh: commands.analysisResults.refresh,
      onContinue: commands.analysisResults.continue,
      onOpen: commands.analysisResults.open,
      onRetryRead: commands.analysisResults.retryRead
    }
  };
  const developerPanel = { model: developerDetailsPanelModel({ history: snapshot.developerRequestHistory }) };

  return (
    <>
      <ProjectScopePanel model={projectScopePanel.model} actions={projectScopePanel.actions} />
      <JobCreatePanel model={jobCreatePanel.model} actions={jobCreatePanel.actions} />
      <AnalysisProviderDirectoryPanel model={analysisProviderPanel.model} actions={analysisProviderPanel.actions} />
      <JobListPanel model={jobListPanel.model} actions={jobListPanel.actions} />
      <section className="workspace-panel" aria-label="Selected Job">
        <SelectedJobDetailsPanel model={selectedJobDetailsPanel.model} actions={selectedJobDetailsPanel.actions} />
        <JobStateUpdatePanel
          state={snapshot.jobScoped.stateUpdate}
          selectedJob={selectedJob}
          actions={{
            onUpdate: commands.stateUpdate.update,
            onRefresh: commands.selectedJob.refresh,
            onCancelPreparation: commands.stateUpdate.cancelPreparation,
            onStopWaiting: commands.stateUpdate.stopWaiting,
            onDiscard: commands.stateUpdate.discard
          }}
        />
        <JobDeletionPanel
          state={snapshot.jobScoped.deletion}
          selectedJob={selectedJob}
          actions={{
            onDelete: commands.deletion.delete,
            onRetry: commands.deletion.retry,
            onCancelPreparation: commands.deletion.cancelPreparation,
            onStopWaiting: commands.deletion.stopWaiting,
            onDiscardRecovery: commands.deletion.discardRecovery
          }}
        />
        <JobCancellationPanel model={jobCancellationPanel.model} actions={jobCancellationPanel.actions} />
      </section>
      <JobProviderSelectionPanel model={providerPanel.model} actions={providerPanel.actions} />
      <ExecutionAttemptsPanel model={executionPanel.model} actions={executionPanel.actions} />
      <AnalysisResultsPanel model={resultsPanel.model} actions={resultsPanel.actions} />
      <DeveloperDetailsPanel model={developerPanel.model} />
    </>
  );
}
