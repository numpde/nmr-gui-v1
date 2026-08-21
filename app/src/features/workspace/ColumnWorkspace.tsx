/** Renders live workspace facts in fixed-width columns without owning them. */
import { forwardRef, type ReactNode, useRef } from "react";

import "./column-workspace.css";

import {
  analysisKindItemsForScope,
  analysisKindRequestScope
} from "./analysis-kind-discovery-state";
import {
  analysisProviderDiscoveryScope,
  analysisProviderItemsForScope
} from "./analysis-provider-discovery-state";
import {
  analysisResultItemsForScope,
  analysisResultRequestScope
} from "./analysis-result-state";
import { ColumnCredential } from "./ColumnCredential";
import { credentialImportIsOpen } from "./credential-import-workflow";
import type { CredentialImportViewHandle } from "./credential-import-view";
import {
  executionAttemptRequestScope,
  executionAttemptsForScope
} from "./execution-attempt-list-state";
import {
  jobListRequestScope,
  jobListResponseForScope
} from "./job-list-state";
import { sameAnalysisProviderRequestScope } from "./analysis-provider-request-scope";
import { sameJobRequestScope } from "./job-request-scope";
import { sameProjectRequestScope } from "./project-request-scope";
import type { WorkspaceViewProps } from "./workspace-view";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";

export const ColumnWorkspaceView = forwardRef<
  CredentialImportViewHandle,
  WorkspaceViewProps
>(function ColumnWorkspaceView({ snapshot, commands }, ref) {
  const addCredentialButtonRef = useRef<HTMLButtonElement>(null);
  const projectRefreshLocked = projectRefreshIsLocked(snapshot);
  const credentialImportOpen = credentialImportIsOpen(
    snapshot.identity.importWorkflow
  );

  return (
    <main className="column-workspace-viewport" aria-label="Workspace">
      <div className="column-workspace">
        <WorkspaceColumn
          id="users"
          title="Users"
          actions={credentialImportOpen ? undefined : (
            <button
              ref={addCredentialButtonRef}
              type="button"
              aria-label="Add"
              disabled={snapshot.identity.credentialChangeLocked}
              onClick={commands.identity.beginReplacement}
            >
              <span aria-hidden="true">+</span>
            </button>
          )}
        >
          <ColumnCredential
            ref={ref}
            activeUserProjectLoadLocked={projectRefreshLocked}
            addButtonRef={addCredentialButtonRef}
            identity={snapshot.identity}
            commands={commands.identity}
            projectLoadUnavailable={snapshot.signingReadiness === "https-required"}
          />
          {snapshot.signingReadiness === "https-required" ? (
            <p role="alert">Signed requests require an HTTPS API origin.</p>
          ) : null}
        </WorkspaceColumn>
        <FeatureErrorBoundary
          failureMessage="Any request already in progress continues, and recovery information is preserved."
          label="Workspace columns"
        >
          <ColumnWorkspaceControls snapshot={snapshot} commands={commands} />
        </FeatureErrorBoundary>
      </div>
    </main>
  );
});

function ColumnWorkspaceControls({ snapshot, commands }: WorkspaceViewProps) {
  const projectRefreshLocked = projectRefreshIsLocked(snapshot);
  const projectDiscovery = snapshot.projectScope.projectDiscovery;
  const projects = projectDiscovery.status === "idle"
    ? []
    : projectDiscovery.projects;
  const projectScope = snapshot.jobList.currentScope;
  const analysisKindState = snapshot.projectScope.analysisKindDiscovery;
  const analysisKinds = projectScope === undefined
    ? []
    : analysisKindItemsForScope(analysisKindState, projectScope);
  const jobListState = snapshot.jobList.state;
  const jobs = projectScope === undefined
    ? []
    : jobListResponseForScope(jobListState, projectScope)?.jobs ?? [];
  const providerScope = snapshot.analysisProvider.currentScope;
  const providerState = snapshot.analysisProvider.state;
  const providers = providerScope === undefined
    ? []
    : analysisProviderItemsForScope(providerState, providerScope);
  const jobScope = snapshot.jobScoped.currentJobScope;
  const attemptState = snapshot.jobScoped.executionAttempts;
  const attempts = jobScope === undefined
    ? []
    : executionAttemptsForScope(attemptState, jobScope);
  const resultList = snapshot.jobScoped.analysisResults.list;
  const results = jobScope === undefined
    ? []
    : analysisResultItemsForScope(resultList, jobScope);

  const analysisFailureScope = analysisKindRequestScope(analysisKindState);
  const analysisFailureIsCurrent = projectScope !== undefined &&
    analysisFailureScope !== undefined &&
    sameProjectRequestScope(analysisFailureScope, projectScope);
  const jobFailureScope = jobListRequestScope(jobListState);
  const jobFailureIsCurrent = projectScope !== undefined &&
    jobFailureScope !== undefined &&
    sameProjectRequestScope(jobFailureScope, projectScope);
  const providerFailureScope = analysisProviderDiscoveryScope(providerState);
  const providerFailureIsCurrent = providerScope !== undefined &&
    providerFailureScope !== undefined &&
    sameAnalysisProviderRequestScope(providerFailureScope, providerScope);
  const attemptFailureScope = executionAttemptRequestScope(attemptState);
  const attemptFailureIsCurrent = jobScope !== undefined &&
    attemptFailureScope !== undefined &&
    sameJobRequestScope(attemptFailureScope, jobScope);
  const resultFailureScope = analysisResultRequestScope(resultList);
  const resultFailureIsCurrent = jobScope !== undefined &&
    resultFailureScope !== undefined &&
    sameJobRequestScope(resultFailureScope, jobScope);

  return (
    <>
      <WorkspaceColumn
        id="projects"
        title="Projects"
        actions={(
          <button
            type="button"
            aria-label="Refresh projects"
            disabled={projectRefreshLocked}
            onClick={commands.projectScope.refreshProjects}
          >
            <span aria-hidden="true">↻</span>
          </button>
        )}
      >
        <div className="column-workspace__content">
          {projects.map((project) => (
            <button
              type="button"
              className="column-workspace__item column-workspace__choice"
              aria-pressed={
                snapshot.projectScope.selectedProjectRef === project.projectRef
              }
              disabled={snapshot.projectScope.projectSelectionLocked}
              key={project.projectRef}
              onClick={() => commands.projectScope.selectProject(project.projectRef)}
            >
              <strong>{project.projectRef}</strong>
            </button>
          ))}
          <FailureMessage state={projectDiscovery} visible />
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn
        id="analyses"
        title="Analyses"
        actions={(
          <button
            type="button"
            aria-label="Refresh analyses"
            disabled={
              projectScope === undefined ||
              analysisKindState.status === "running" ||
              snapshot.projectScope.analysisKindSelectionDisabled
            }
            onClick={commands.projectScope.refreshAnalysisKinds}
          >
            <span aria-hidden="true">↻</span>
          </button>
        )}
      >
        <div className="column-workspace__content">
          {analysisKinds.map((analysisKind) => (
            <button
              type="button"
              className="column-workspace__item column-workspace__choice"
              aria-pressed={
                snapshot.projectScope.selectedAnalysisKindRef ===
                  analysisKind.analysisKindRef
              }
              disabled={snapshot.projectScope.analysisKindSelectionDisabled}
              key={analysisKind.analysisKindRef}
              onClick={() => commands.projectScope.selectAnalysisKind(
                analysisKind.analysisKindRef
              )}
            >
              <strong>{analysisKind.name}</strong>
              <small>{analysisKind.analysisKindRef}</small>
            </button>
          ))}
          <FailureMessage
            state={analysisKindState}
            visible={analysisFailureIsCurrent}
          />
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn
        id="providers"
        title="Providers"
        actions={(
          <button
            type="button"
            aria-label="Refresh providers"
            disabled={
              providerScope === undefined || providerState.status === "running"
            }
            onClick={commands.analysisProvider.refresh}
          >
            <span aria-hidden="true">↻</span>
          </button>
        )}
      >
        <div className="column-workspace__content">
          {providers.map((provider) => (
            <article className="column-workspace__item" key={provider.providerRef}>
              <strong>{provider.displayName}</strong>
              <span>{provider.offeringDescription}</span>
              <small>{provider.providerRef}</small>
            </article>
          ))}
          <FailureMessage state={providerState} visible={providerFailureIsCurrent} />
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn
        id="jobs"
        title="Jobs"
        actions={(
          <button
            type="button"
            aria-label="Refresh jobs"
            disabled={snapshot.jobList.refresh.status !== "ready"}
            onClick={commands.jobList.refresh}
          >
            <span aria-hidden="true">↻</span>
          </button>
        )}
      >
        <div className="column-workspace__content">
          {jobs.map((job) => (
            <button
              type="button"
              className="column-workspace__item column-workspace__choice"
              aria-pressed={snapshot.jobList.selectedJobRef === job.jobRef}
              disabled={snapshot.jobList.selectionDisabled}
              key={job.jobRef}
              onClick={() => commands.jobList.select(job.jobRef)}
            >
              <strong>{job.description}</strong>
              <small>{job.jobRef}</small>
              <small>{job.analysisKindRef} · {job.state}</small>
            </button>
          ))}
          <FailureMessage state={jobListState} visible={jobFailureIsCurrent} />
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn
        id="attempts"
        title="Attempts"
        actions={(
          <button
            type="button"
            aria-label="Refresh attempts"
            disabled={jobScope === undefined || attemptState.status === "running"}
            onClick={commands.executionAttempts.refresh}
          >
            <span aria-hidden="true">↻</span>
          </button>
        )}
      >
        <div className="column-workspace__content">
          {attempts.map((attempt) => (
            <article
              className="column-workspace__item"
              key={attempt.executionAttemptRef}
            >
              <strong>{attempt.executionAttemptRef}</strong>
              <span>{attempt.state.replace("_", " ")}</span>
              <small>{attempt.providerRef}</small>
            </article>
          ))}
          {attemptState.status === "error" && attemptFailureIsCurrent ? (
            <p role="alert">{attemptState.message}</p>
          ) : null}
        </div>
      </WorkspaceColumn>
      <WorkspaceColumn
        id="results"
        title="Results"
        actions={(
          <button
            type="button"
            aria-label="Refresh results"
            disabled={jobScope === undefined || resultList.status === "running"}
            onClick={commands.analysisResults.refresh}
          >
            <span aria-hidden="true">↻</span>
          </button>
        )}
      >
        <div className="column-workspace__content">
          {results.map((result) => (
            <article
              className="column-workspace__item"
              key={result.analysisResultRef}
            >
              <strong>{result.analysisResultRef}</strong>
              <span>{result.resultSchemaId}</span>
              <small>{result.providerRef} · {result.resultByteLength} bytes</small>
            </article>
          ))}
          {resultList.status === "error" && resultFailureIsCurrent ? (
            <p role="alert">{resultList.message}</p>
          ) : null}
        </div>
      </WorkspaceColumn>
    </>
  );
}

function projectRefreshIsLocked(snapshot: WorkspaceViewProps["snapshot"]): boolean {
  return snapshot.signingReadiness !== "ready" ||
    snapshot.projectScope.projectDiscovery.status === "running" ||
    snapshot.projectScope.projectSelectionLocked;
}

function WorkspaceColumn({
  actions,
  children,
  id,
  title
}: Readonly<{
  actions?: ReactNode;
  children: ReactNode;
  id: string;
  title: string;
}>) {
  const headingId = `column-${id}`;
  return (
    <section
      className="column-workspace__column"
      aria-labelledby={headingId}
    >
      <header className="column-workspace__header">
        <h2 id={headingId}>{title}</h2>
        {actions === undefined ? null : (
          <div className="column-workspace__actions">{actions}</div>
        )}
      </header>
      <div className="column-workspace__body">{children}</div>
    </section>
  );
}

type FailureState =
  | WorkspaceViewProps["snapshot"]["projectScope"]["projectDiscovery"]
  | WorkspaceViewProps["snapshot"]["projectScope"]["analysisKindDiscovery"]
  | WorkspaceViewProps["snapshot"]["analysisProvider"]["state"]
  | WorkspaceViewProps["snapshot"]["jobList"]["state"];

function FailureMessage({
  state,
  visible
}: Readonly<{ state: FailureState; visible: boolean }>) {
  if (
    !visible ||
    state.status === "idle" ||
    state.status === "running" ||
    state.status === "success"
  ) return null;
  const message = "message" in state ? state.message : state.title;
  return <p role="alert">{message}</p>;
}
