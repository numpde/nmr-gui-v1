import { ResourceRefreshButton } from "./ResourceRefreshButton";
import type { RefreshableResource } from "./refreshable-resource";
import { SymbolButton } from "../../ui/SymbolButton";
import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { ProjectRef } from "../../api/project-ref";
import { PreviewFacts } from "./PreviewFacts";
import { LastRefreshed } from "./LastRefreshed";
import type {
  AnalysisKindDirectoryView,
  ProjectDirectoryView,
  ProjectScopePanelModel
} from "./project-scope-panel-model";
import { PROJECT_DIRECTORY_LABELS } from "./directory-presentation";
import { RESOURCE_LABELS } from "../../ui/resource-presentation";

/**
 * @displayWhen An unconfirmed submission is retained while the workspace Project selection is null.
 * @evidence The original attempt keeps its captured Project; a retry does not retarget it or establish the earlier outcome.
 */
const FROZEN_SUBMISSION_PROJECT_MESSAGE = "Your submission is still unconfirmed. Retrying it will use its original Project, even though the workspace’s Project selection has been cleared.";

export type ProjectScopePanelActions = Readonly<{
  onRefreshProjects: () => void;
  onContinueProjects: () => void;
  onSelectProject: (projectRef: ProjectRef | null) => void;
  onRefreshAnalysisKinds: () => void;
  onContinueAnalysisKinds: () => void;
  onSelectAnalysisKind: (analysisKindRef: AnalysisKindRef | null) => void;
}>;

export type ProjectScopePanelProps = Readonly<{
  refreshProjects: RefreshableResource;
  refreshKinds: RefreshableResource;
  model: ProjectScopePanelModel;
  actions: ProjectScopePanelActions;
}>;

function ProjectDirectory({
  view,
  actions
}: Readonly<{
  view: ProjectDirectoryView;
  actions: ProjectScopePanelActions;
}>) {
  if (view.kind === "idle") return null;
  if (view.kind === "loading" || view.kind === "empty") {
    return <p role="status">{view.message}</p>;
  }
  if (view.kind === "failure") {
    return <p role="alert">{view.message}</p>;
  }
  return (
    <div className="scope-controls">
      {view.retainedFailure === null ? null : (
        <>
          <p role="alert">{view.retainedFailure.message}</p>
          {view.retainedFailure.retry === null ? null : (
            <SymbolButton
              label="Retry project page"
              symbol="↻"
              className="secondary-button"
              disabled={view.retainedFailure.retry.state === "disabled"}
              busy={false}
              onClick={actions.onContinueProjects}
            />
          )}
        </>
      )}
      <div className="field">
        <select
          id="project-scope"
          aria-label={RESOURCE_LABELS.project}
          value={view.selectedProjectRef ?? ""}
          disabled={view.selectionDisabled}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (value === "") {
              actions.onSelectProject(null);
              return;
            }
            const option = view.options.find(
              (candidate) => candidate.projectRef === value
            );
            if (option !== undefined) {
              actions.onSelectProject(option.projectRef);
            }
          }}
        >
          <option value="">Choose a project</option>
          {view.options.map((option) => (
            <option key={option.projectRef} value={option.projectRef}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      {view.continuation === null ? null : (
        <SymbolButton
          label={PROJECT_DIRECTORY_LABELS.more}
          symbol="↓"
          className="secondary-button"
          disabled={view.continuation.state !== "ready"}
          aria-busy={view.continuation.state === "busy"}
          busy={false}
          onClick={actions.onContinueProjects}
        />
      )}
    </div>
  );
}

function AnalysisKindDirectory({
  resource,
  view,
  actions
}: Readonly<{
  resource: RefreshableResource;
  view: AnalysisKindDirectoryView;
  actions: ProjectScopePanelActions;
}>) {
  const recency = (
    <LastRefreshed
      timestamp={view.lastRefreshedAt}
      subject="Analysis kinds"
    />
  );
  const refresh = <ResourceRefreshButton label="Refresh analysis kinds" resource={resource}
    className="secondary-button" busy={view.kind === "loading"}
    disabled={view.kind === "loading" || (view.kind === "populated" ? view.selectionDisabled : view.actionDisabled)} />;
  if (view.kind === "idle") {
    return (
      <div className="scope-controls">
        {recency}
        <SymbolButton
          label="Load analysis kinds"
          symbol="↓"
          className="secondary-button"
          disabled={view.actionDisabled}
          busy={false}
          onClick={actions.onRefreshAnalysisKinds}
        />
      </div>
    );
  }
  if (view.kind === "loading") {
    return (
      <div className="scope-controls">
        {recency}
        {refresh}
        <p role="status">{view.message}</p>
      </div>
    );
  }
  if (view.kind === "empty") {
    return (
      <div className="scope-controls">
        {recency}
        {refresh}
        <p role="status">{view.message}</p>

      </div>
    );
  }
  if (view.kind === "failure") {
    return (
      <div className="scope-controls">
        {recency}
        {refresh}
        <p role="alert">{view.message}</p>
        <SymbolButton
          label="Retry analysis kinds"
          symbol="↻"
          className="secondary-button"
          disabled={view.actionDisabled}
          busy={false}
          onClick={actions.onRefreshAnalysisKinds}
        />
      </div>
    );
  }
  return (
    <div className="scope-controls">
      {recency}
        {refresh}
      {view.retainedFailure === null ? null : (
        <>
          <p role="alert">{view.retainedFailure.message}</p>
          <SymbolButton
            label="Retry analysis kinds"
            symbol="↻"
            className="secondary-button"
            disabled={view.retainedFailure.retryState === "disabled"}
            busy={false}
            onClick={view.retainedFailure.retryAction === "refresh"
              ? actions.onRefreshAnalysisKinds
              : actions.onContinueAnalysisKinds}
          />
        </>
      )}
      <div className="field">
        <select
          id="analysis-kind-scope"
          aria-label={RESOURCE_LABELS.analysisKind}
          value={view.selectedAnalysisKindRef ?? ""}
          disabled={view.selectionDisabled}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (value === "") {
              actions.onSelectAnalysisKind(null);
              return;
            }
            const option = view.options.find(
              (candidate) => candidate.analysisKindRef === value
            );
            if (option !== undefined) {
              actions.onSelectAnalysisKind(option.analysisKindRef);
            }
          }}
        >
          <option value="">Choose an analysis kind</option>
          {view.options.map((option) => (
            <option key={option.analysisKindRef} value={option.analysisKindRef}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      {view.continuation === null ? null : (
        <SymbolButton
          label="Load more analysis kinds"
          symbol="↓"
          className="secondary-button"
          disabled={view.continuation.state !== "ready"}
          aria-busy={view.continuation.state === "busy"}
          busy={false}
          onClick={actions.onContinueAnalysisKinds}
        />
      )}
    </div>
  );
}

export function ProjectScopePanel({
  refreshProjects, refreshKinds,
  model,
  actions
}: ProjectScopePanelProps) {
  return (
    <section className="workspace-panel" aria-label="Project scope">
      <div className="job-list-controls">
        <div>
          <h3>{RESOURCE_LABELS.project}</h3>
          {model.mode === "interactive" ? (
            <LastRefreshed timestamp={model.projects.lastRefreshedAt} />
          ) : null}
          {model.mode === "frozen-recovery" ? (
            <p>
              {FROZEN_SUBMISSION_PROJECT_MESSAGE}
            </p>
          ) : null}
        </div>
        {model.mode === "interactive" ? (
          <ResourceRefreshButton
            label={PROJECT_DIRECTORY_LABELS.refresh}
            className="secondary-button"
            disabled={model.projects.action.state !== "ready"}
            busy={model.projects.action.state === "busy"}
            resource={refreshProjects}
          />
        ) : null}
      </div>
      {model.mode === "frozen-recovery" ? (
        <PreviewFacts facts={[{
          label: "Submission being recovered",
          value: model.projectRef
        }]} />
      ) : (
        <>
          <ProjectDirectory view={model.projects} actions={actions} />
          {model.analysisKinds === null ? null : (
            <AnalysisKindDirectory resource={refreshKinds} view={model.analysisKinds} actions={actions} />
          )}
        </>
      )}
    </section>
  );
}
