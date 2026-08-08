import type { AnalysisKindRef } from "../../api/analysis-kind-ref";
import type { ProjectRef } from "../../api/project-ref";
import { PreviewFacts } from "./PreviewFacts";
import { LastRefreshed } from "./LastRefreshed";
import type {
  AnalysisKindDirectoryView,
  ProjectDirectoryView,
  ProjectScopePanelModel
} from "./project-scope-panel-model";

export type ProjectScopePanelActions = Readonly<{
  onRefreshProjects: () => void;
  onContinueProjects: () => void;
  onSelectProject: (projectRef: ProjectRef | null) => void;
  onRefreshAnalysisKinds: () => void;
  onContinueAnalysisKinds: () => void;
  onSelectAnalysisKind: (analysisKindRef: AnalysisKindRef | null) => void;
}>;

export type ProjectScopePanelProps = Readonly<{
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
            <button
              type="button"
              className="secondary-button"
              disabled={view.retainedFailure.retry.state === "disabled"}
              onClick={actions.onContinueProjects}
            >
              Retry project page
            </button>
          )}
        </>
      )}
      <div className="field">
        <select
          id="project-scope"
          aria-label="Project"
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
        <button
          type="button"
          className="secondary-button"
          onClick={actions.onContinueProjects}
          disabled={view.continuation.state !== "ready"}
          aria-busy={view.continuation.state === "busy"}
        >
          Load more projects
        </button>
      )}
    </div>
  );
}

function AnalysisKindDirectory({
  view,
  actions
}: Readonly<{
  view: AnalysisKindDirectoryView;
  actions: ProjectScopePanelActions;
}>) {
  const recency = (
    <LastRefreshed
      timestamp={view.lastRefreshedAt}
      subject="Analysis kinds"
    />
  );
  if (view.kind === "idle") {
    return (
      <div className="scope-controls">
        {recency}
        <button
          type="button"
          className="secondary-button"
          onClick={actions.onRefreshAnalysisKinds}
          disabled={view.actionDisabled}
        >
          Load analysis kinds
        </button>
      </div>
    );
  }
  if (view.kind === "loading") {
    return (
      <div className="scope-controls">
        {recency}
        <p role="status">{view.message}</p>
      </div>
    );
  }
  if (view.kind === "empty") {
    return (
      <div className="scope-controls">
        {recency}
        <p role="status">{view.message}</p>
        <button
          type="button"
          className="secondary-button"
          onClick={actions.onRefreshAnalysisKinds}
          disabled={view.actionDisabled}
        >
          Refresh analysis kinds
        </button>
      </div>
    );
  }
  if (view.kind === "failure") {
    return (
      <div className="scope-controls">
        {recency}
        <p role="alert">{view.message}</p>
        <button
          type="button"
          className="secondary-button"
          onClick={actions.onRefreshAnalysisKinds}
          disabled={view.actionDisabled}
        >
          Retry analysis kinds
        </button>
      </div>
    );
  }
  return (
    <div className="scope-controls">
      {recency}
      {view.retainedFailure === null ? null : (
        <>
          <p role="alert">{view.retainedFailure.message}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={view.retainedFailure.retryAction === "refresh"
              ? actions.onRefreshAnalysisKinds
              : actions.onContinueAnalysisKinds}
            disabled={view.retainedFailure.retryState === "disabled"}
          >
            Retry analysis kinds
          </button>
        </>
      )}
      <div className="field">
        <select
          id="analysis-kind-scope"
          aria-label="Analysis kind"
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
        <button
          type="button"
          className="secondary-button"
          onClick={actions.onContinueAnalysisKinds}
          disabled={view.continuation.state !== "ready"}
          aria-busy={view.continuation.state === "busy"}
        >
          Load more analysis kinds
        </button>
      )}
    </div>
  );
}

export function ProjectScopePanel({
  model,
  actions
}: ProjectScopePanelProps) {
  return (
    <section className="workspace-panel" aria-label="Project scope">
      <div className="job-list-controls">
        <div>
          <h3>Project</h3>
          {model.mode === "interactive" ? (
            <LastRefreshed timestamp={model.projects.lastRefreshedAt} />
          ) : null}
          {model.mode === "frozen-recovery" ? (
            <p>
              The unconfirmed submission keeps its original project while
              workspace scope is reset.
            </p>
          ) : null}
        </div>
        {model.mode === "interactive" ? (
          <button
            type="button"
            className="secondary-button"
            onClick={actions.onRefreshProjects}
            disabled={model.projects.action.state !== "ready"}
            aria-busy={model.projects.action.state === "busy"}
            aria-label="Refresh projects"
          >
            Refresh
          </button>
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
            <AnalysisKindDirectory view={model.analysisKinds} actions={actions} />
          )}
        </>
      )}
    </section>
  );
}
