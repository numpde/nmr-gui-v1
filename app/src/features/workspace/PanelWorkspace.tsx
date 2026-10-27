import { CredentialInvitationCard } from "./CredentialInvitationCard";
import { NotificationQueue } from "../../ui/NotificationQueue";
/** Owns the panel workspace page shell, visible panels, and presentation-only models. */
import { forwardRef, useRef, type ReactNode } from "react";

import "../../styles/app.css";

import type { ExecutionAttemptsPanelProps } from "./ExecutionAttemptsPanel";
import type { AnalysisResultsPanelProps } from "./AnalysisResultsPanel";
import { selectedJobResourceSelection } from "./selected-job-state";
import { ProjectScopePanel } from "./ProjectScopePanel";
import { projectScopePanelModel } from "./project-scope-panel-model";
import { JobCreatePanel } from "./JobCreatePanel";
import { AnalysisProviderDirectoryPanel } from "./AnalysisProviderDirectoryPanel";
import { analysisProviderDirectoryPanelModel } from "./analysis-provider-directory-panel-model";
import { JobListPanel } from "./JobListPanel";
import { jobListPanelModel } from "./job-list-panel-model";
import { SelectedJobDetailsPanel } from "./SelectedJobDetailsPanel";
import {
  jobCancellationPanelProps,
  jobCreatePanelProps,
  jobDeletionBinding,
  jobProviderSelectionPanelProps,
  jobStateUpdateBinding,
  selectedJobDetailsPanelProps
} from "./job-panel-bindings";
import { JobCancellationPanel } from "./JobCancellationPanel";
import { JobDeletionPanel } from "./JobDeletionPanel";
import { JobStateUpdatePanel } from "./JobStateUpdatePanel";
import { JobProviderSelectionPanel } from "./JobProviderSelectionPanel";
import { ExecutionAttemptsPanel } from "./ExecutionAttemptsPanel";
import { executionAttemptsPanelModel } from "./execution-attempts-panel-model";
import { AnalysisResultsPanel } from "./AnalysisResultsPanel";
import { analysisResultsPanelModel } from "./analysis-results-panel-model";
import { DeveloperDetailsPanel } from "./DeveloperDetailsPanel";
import { developerDetailsPanelModel } from "./developer-details-panel-model";
import { AuthenticationVerificationPanel } from "./AuthenticationVerificationPanel";
import { SigningPanel } from "./SigningPanel";
import { signingPanelModel } from "./signing-panel-model";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";
import { PreferenceControlDock } from "../../ui/PreferenceControlDock";
import type {
  WorkspaceViewProps
} from "./workspace-view";
import type { CredentialImportViewHandle } from "./credential-import-view";
import { CREDENTIAL_MESSAGES } from "./credential-presentation";
import { APPLICATION_LABELS } from "../../ui/application-presentation";

type PanelWorkspaceProps = Readonly<{
  children: ReactNode;
  sourceCommit: string | null;
  apiOrigin: string;
}>;

export function PanelWorkspace({ children, sourceCommit, apiOrigin }: PanelWorkspaceProps) {
  const shortCommit = sourceCommit === null ? null : sourceCommit.slice(0, 7);
  return (
    <div className="app-page">
      <PreferenceControlDock apiOrigin={apiOrigin}>{null}</PreferenceControlDock>
      <main className="app-shell" aria-labelledby="app-title">
        <header className="app-header">
          <h1 id="app-title" className="app-title">{APPLICATION_LABELS.panelWorkspace}</h1>
        </header>
        {children}
      </main>
      <footer className="app-footer" aria-label="Workspace information">
        {shortCommit === null ? (
          APPLICATION_LABELS.developmentBuild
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
  const workspaceElement = useRef<HTMLDivElement>(null);
  const signingModel = signingPanelModel(snapshot.identity);
  return (
    <div className="workspace-sections" ref={workspaceElement} tabIndex={-1}>
      <CredentialInvitationCard identity={snapshot.identity} commands={commands.identity} />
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
      <NotificationQueue restorePageFocus={() => workspaceElement.current?.focus()} queue={snapshot.notifications} dismiss={commands.notifications.dismiss} />
      {/* Keep workflow and request state mounted when only its view fails. */}
      <FeatureErrorBoundary
        failureMessage={CREDENTIAL_MESSAGES.deactivationEffects}
        label="Workspace controls"
      >
        <PanelWorkspaceControls snapshot={snapshot} commands={commands} />
      </FeatureErrorBoundary>
    </div>
  );
});

function PanelWorkspaceControls({ snapshot, commands }: WorkspaceViewProps) {
  if (snapshot.signingReadiness === "credential-required") return null;
  if (snapshot.signingReadiness === "https-required") {
    return <p role="alert">{CREDENTIAL_MESSAGES.httpsRequired}</p>;
  }

  const project = snapshot.projectScope;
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
  const jobCreatePanel = jobCreatePanelProps({ snapshot, commands });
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
      selectedJobRef: selectedJob?.target.selection ?? null,
      descriptionUpdate: snapshot.jobScoped.descriptionUpdate
    }),
    actions: {
      onRefresh: commands.jobList.refresh,
      onContinue: commands.jobList.continue,
      onSelect: commands.jobList.select
    }
  };
  const selectedResource = selectedJobResourceSelection(
    selectedJob,
    currentJobScope
  );
  const selectedJobDetailsPanel = selectedJobDetailsPanelProps({
    snapshot,
    commands
  });
  const jobCancellationPanel = jobCancellationPanelProps({
    snapshot,
    commands
  });
  const jobDeletion = jobDeletionBinding({ snapshot, commands });
  const stateUpdate = jobStateUpdateBinding({ snapshot, commands });
  const providerPanel = jobProviderSelectionPanelProps({
    snapshot,
    commands,
    beginEdit: commands.providerSelection.beginEdit,
    beginEditAllowed: true
  });
  const executionPanel: ExecutionAttemptsPanelProps = {
    refreshResource: commands.resources.attempts,
    manualReadStatus: snapshot.jobScoped.manualReadStatus,
    model: executionAttemptsPanelModel({
      state: snapshot.jobScoped.executionAttempts,
      selection: selectedResource
    }),
    actions: {
      onRefresh: commands.executionAttempts.refresh,
      onContinue: commands.executionAttempts.continue
    }
  };
  const resultsPanel: AnalysisResultsPanelProps = {
    refreshResource: commands.resources.results,
    manualReadStatus: snapshot.jobScoped.manualReadStatus,
    model: analysisResultsPanelModel({
      state: snapshot.jobScoped.analysisResults,
      selection: selectedResource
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
      <ProjectScopePanel refreshProjects={commands.resources.projects} refreshKinds={commands.resources.kinds} model={projectScopePanel.model} actions={projectScopePanel.actions} />
      <JobCreatePanel {...jobCreatePanel} />
      <AnalysisProviderDirectoryPanel refreshResource={commands.resources.providers} model={analysisProviderPanel.model} actions={analysisProviderPanel.actions} />
      <JobListPanel refreshResource={commands.resources.jobs} model={jobListPanel.model} actions={jobListPanel.actions} />
      <section className="workspace-panel" aria-label="Selected Job">
        <SelectedJobDetailsPanel
          {...selectedJobDetailsPanel}
          manualReadStatus={snapshot.jobScoped.manualReadStatus}
        />
        <JobStateUpdatePanel
          {...stateUpdate}
          manualReadStatus={snapshot.jobScoped.manualReadStatus}
        />
        <JobDeletionPanel {...jobDeletion} />
        <JobCancellationPanel {...jobCancellationPanel} />
      </section>
      <JobProviderSelectionPanel refreshResource={commands.resources.providerSelection}
        model={providerPanel.model}
        actions={providerPanel.actions}
        manualReadStatus={snapshot.jobScoped.manualReadStatus}
      />
      <ExecutionAttemptsPanel {...executionPanel} />
      <AnalysisResultsPanel {...resultsPanel} />
      <DeveloperDetailsPanel model={developerPanel.model} />
    </>
  );
}
