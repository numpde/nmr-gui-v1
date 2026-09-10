import { RelativeTime } from "../RelativeTime";
import { StatusDisplay } from "../../ui/StatusDisplay";

import type {
  AnalysisProviderDirectoryPanelModel
} from "./analysis-provider-directory-panel-model";
import { PreviewFacts } from "./PreviewFacts";
import { LastRefreshed } from "./LastRefreshed";

export type AnalysisProviderDirectoryPanelActions = Readonly<{
  onRefresh: () => void;
  onContinue: () => void;
}>;

export type AnalysisProviderDirectoryPanelProps = Readonly<{
  model: AnalysisProviderDirectoryPanelModel;
  actions: AnalysisProviderDirectoryPanelActions;
}>;

export function AnalysisProviderDirectoryPanel({
  model,
  actions
}: AnalysisProviderDirectoryPanelProps) {
  return (
    <section
      className="workspace-panel"
      aria-label="Analysis provider directory"
    >
      <div className="job-list-controls">
        <div>
          <h3>Analysis providers</h3>
          <div id="analysis-provider-scope-status">
            {model.context.kind === "unavailable"
              ? <p>{model.context.message}</p>
              : <PreviewFacts facts={[
                { label: "Project", value: model.context.projectRef },
                { label: "Analysis kind", value: model.context.analysisKindRef }
              ]} />}
          </div>
          <LastRefreshed timestamp={model.lastRefreshedAt} />
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={model.action.state === "disabled"}
          aria-busy={model.action.state === "busy"}
          aria-label="Refresh providers"
          aria-describedby="analysis-provider-scope-status"
          onClick={actions.onRefresh}
        >
          Refresh
        </button>
      </div>
      {model.body.kind === "hidden" ? null : (
        <>
          {model.body.failureMessage === null
            ? null
            : <p role="alert">{model.body.failureMessage}</p>}
          {model.body.providers.length === 0 ? null : (
            <ul className="provider-directory-list">
              {model.body.providers.map((provider) => (
                <li key={provider.providerRef}>
                  <PreviewFacts facts={[
                    { label: "Provider", value: provider.providerLabel },
                    { label: "Offering", value: provider.offeringDescription },
                    {
                      label: "Last hello",
                      value: <StatusDisplay mark="success"
                        label={<RelativeTime timestamp={provider.lastHelloAt} />} />
                    }
                  ]} />
                </li>
              ))}
            </ul>
          )}
          {model.body.continuationAvailable ? (
            <button
              type="button"
              className="secondary-button"
              onClick={actions.onContinue}
            >
              Load more providers
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}
