import { ResourceRefreshButton } from "./ResourceRefreshButton";
import type { RefreshableResource } from "./refreshable-resource";
import { SymbolButton } from "../../ui/SymbolButton";
import { RelativeTime } from "../RelativeTime";
import { StatusDisplay } from "../../ui/StatusDisplay";

import type {
  AnalysisProviderDirectoryPanelModel
} from "./analysis-provider-directory-panel-model";
import { PreviewFacts } from "./PreviewFacts";
import { LastRefreshed } from "./LastRefreshed";
import { PROVIDER_DIRECTORY_LABELS } from "./directory-presentation";
import { METADATA_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

export type AnalysisProviderDirectoryPanelActions = Readonly<{
  onRefresh: () => void;
  onContinue: () => void;
}>;

export type AnalysisProviderDirectoryPanelProps = Readonly<{
  refreshResource: RefreshableResource;
  model: AnalysisProviderDirectoryPanelModel;
  actions: AnalysisProviderDirectoryPanelActions;
}>;

export function AnalysisProviderDirectoryPanel({ refreshResource,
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
          <h3>{RESOURCE_LABELS.analysisProviders}</h3>
          <div id="analysis-provider-scope-status">
            {model.context.kind === "unavailable"
              ? <p>{model.context.message}</p>
              : <PreviewFacts facts={[
                { label: RESOURCE_LABELS.project, value: model.context.projectRef },
                { label: RESOURCE_LABELS.analysisKind, value: model.context.analysisKindRef }
              ]} />}
          </div>
          <LastRefreshed timestamp={model.lastRefreshedAt} />
        </div>
        <ResourceRefreshButton
          label={PROVIDER_DIRECTORY_LABELS.refresh}
          className="secondary-button"
          disabled={model.action.state === "disabled"}
          aria-describedby="analysis-provider-scope-status"
          busy={model.action.state === "busy"}
          resource={refreshResource}
        />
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
                    { label: RESOURCE_LABELS.provider, value: provider.providerLabel },
                    { label: "Offering", value: provider.offeringDescription },
                    {
                      label: METADATA_LABELS.lastHello,
                      value: <StatusDisplay mark="success"
                        label={<RelativeTime timestamp={provider.lastHelloAt} />} />
                    }
                  ]} />
                </li>
              ))}
            </ul>
          )}
          {model.body.continuationAvailable ? (
            <SymbolButton
              label={PROVIDER_DIRECTORY_LABELS.more}
              symbol="↓"
              className="secondary-button"
              disabled={false}
              busy={false}
              onClick={actions.onContinue}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
