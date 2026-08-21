/** Owns the panel workspace page shell, visible panels, and presentation-only models. */
import { forwardRef, type ReactNode } from "react";

import "../../styles/app.css";

import type { JobProviderSelectionPanelProps } from "./JobProviderSelectionPanel";
import type { JobCancellationPanelProps } from "./JobCancellationPanel";
import type { SelectedJobDetailsPanelProps } from "./SelectedJobDetailsPanel";
import type { ExecutionAttemptsPanelProps } from "./ExecutionAttemptsPanel";
import type { AnalysisResultsPanelProps } from "./AnalysisResultsPanel";
import type { JobCreatePanelActions } from "./JobCreatePanel";
import type { SelectedJobResourceSelection } from "./selected-job-state";
import { ProjectScopePanel } from "./ProjectScopePanel";
import { projectScopePanelModel } from "./project-scope-panel-model";
import { JobCreatePanel } from "./JobCreatePanel";
import {
  jobCreatePanelModel,
  jobCreateStartView
} from "./job-create-panel-model";
import { AnalysisProviderDirectoryPanel } from "./AnalysisProviderDirectoryPanel";
import { analysisProviderDirectoryPanelModel } from "./analysis-provider-directory-panel-model";
import { analysisProviderItemsForScope } from "./analysis-provider-discovery-state";
import { JobListPanel } from "./JobListPanel";
import { jobListPanelModel, jobListRefreshView } from "./job-list-panel-model";
import { SelectedJobDetailsPanel } from "./SelectedJobDetailsPanel";
import { selectedJobDetailsPanelModel } from "./selected-job-details-panel-model";
import { JobCancellationPanel } from "./JobCancellationPanel";
import { JobDeletionPanel } from "./JobDeletionPanel";
import { JobStateUpdatePanel } from "./JobStateUpdatePanel";
import { jobCancellationPanelModel } from "./job-cancellation-panel-model";
import { JobProviderSelectionPanel } from "./JobProviderSelectionPanel";
import { jobProviderSelectionPanelModel } from "./job-provider-selection-panel-model";
import { ExecutionAttemptsPanel } from "./ExecutionAttemptsPanel";
import { executionAttemptsPanelModel } from "./execution-attempts-panel-model";
import { AnalysisResultsPanel } from "./AnalysisResultsPanel";
import { analysisResultsPanelModel } from "./analysis-results-panel-model";
import { DeveloperDetailsPanel } from "./DeveloperDetailsPanel";
import { developerDetailsPanelModel } from "./developer-details-panel-model";
import { AuthenticationVerificationPanel } from "./AuthenticationVerificationPanel";
import { SigningPanel } from "./SigningPanel";
import { signingPanelModel } from "./signing-panel-model";
import { credentialImportIsOpen } from "./credential-import-workflow";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";
import ThemeToggle from "../../ui/ThemeToggle";
import type {
  WorkspaceViewProps
} from "./workspace-view";
import type { CredentialImportViewHandle } from "./credential-import-view";

type PanelWorkspaceProps = Readonly<{
  children: ReactNode;
  sourceCommit: string | null;
}>;

export function PanelWorkspace({ children, sourceCommit }: PanelWorkspaceProps) {
  const shortCommit = sourceCommit === null ? null : sourceCommit.slice(0, 7);
  return (
    <div className="app-page">
      <main className="app-shell" aria-labelledby="app-title">
        <header className="app-header">
          <h1 id="app-title" className="app-title">
            Workspace A
          </h1>
          <ThemeToggle />
        </header>
        {children}
      </main>
      <footer className="app-footer" aria-label="Build information">
        {shortCommit === null ? (
          "Development build"
        ) : (
          <>
            Commit <code>{shortCommit}</code>
          </>
        )}
      </footer>
    </div>
  );
}

export const PanelWorkspaceView = forwardRef<
  CredentialImportViewHandle,
  WorkspaceViewProps
>(function PanelWorkspaceView({ snapshot, commands }, ref) {
  const signingModel = signingPanelModel(snapshot.identity);
  return (
    <div className="workspace-sections">
      <SigningPanel
        ref={ref}
        model={signingModel}
        actions={{
          onRemember: commands.identity.remember,
          onRemoveSavedCopy: commands.identity.removeSavedCopy,
          onUseRememberedCredential: commands.identity.useRememberedCredential,
          onRemoveRememberedCredential:
            commands.identity.removeRememberedCredential,
          onBeginReplacement: commands.identity.beginReplacement,
          onForget: commands.identity.forget,
          onFileSelected: commands.identity.selectFile,
          onDraftChanged: commands.identity.changeDraft,
          onCredentialTextPasted: commands.identity.pasteCredentialText,
          onImportDraft: commands.identity.importDraft,
          onCancelImport: commands.identity.cancelImport
        }}
      />
      <AuthenticationVerificationPanel
        state={snapshot.identity.authenticationVerification}
        onVerify={commands.identity.verifyAuthentication}
      />
      {snapshot.tabLocalMutationRecovery ? (
        <p className="message-warning" role="alert">
          Recovery information for an unfinished change is stored only in this
          tab. Reloading or closing the tab discards it.
        </p>
      ) : null}
      {/* Keep workflow and request state mounted when only its view fails. */}
      <FeatureErrorBoundary
        failureMessage="Any request already in progress continues, and recovery information is preserved."
        label="Workspace controls"
        retryLabel="Try again"
      >
        <PanelWorkspaceControls snapshot={snapshot} commands={commands} />
      </FeatureErrorBoundary>
    </div>
  );
});

function PanelWorkspaceControls({ snapshot, commands }: WorkspaceViewProps) {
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
    model: jobCreatePanelModel({
      ...snapshot.jobCreate,
      selectedProjectRef: project.selectedProjectRef,
      currentProjectRef: project.currentScope?.projectRef ?? null,
      start: jobCreateStartView(snapshot.jobCreate.start)
    }),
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
  const selectedJob = snapshot.jobScoped.selectedJob;
  const jobListPanel = {
    model: jobListPanelModel({
      ...snapshot.jobList,
      currentScope: project.currentScope,
      selectedProjectRef: project.selectedProjectRef,
      selectedJobRef: selectedJob?.target.selection ?? null,
      refresh: jobListRefreshView(snapshot.jobList.refresh)
    }),
    actions: {
      onRefresh: commands.jobList.refresh,
      onContinue: commands.jobList.continue,
      onSelect: commands.jobList.select
    }
  };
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
      beginAvailable: target !== undefined,
      credentialImportOpen: credentialImportIsOpen(
        snapshot.identity.importWorkflow
      )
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
  const providerSelection = snapshot.jobScoped.providerSelection;
  const providerWorkflow = providerSelection.workflow;
  const providerScope = snapshot.analysisProvider.currentScope;
  const availableProviders = providerScope === undefined ||
    selectedJob === undefined ||
    selectedJob.snapshot.analysisKindRef !== providerScope.analysisKindRef
    ? []
    : analysisProviderItemsForScope(
      snapshot.analysisProvider.state,
      providerScope
    );
  const providerPanel: JobProviderSelectionPanelProps = {
    model: jobProviderSelectionPanelModel({
      state: providerSelection,
      selection: selectedResource,
      availableProviders,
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
