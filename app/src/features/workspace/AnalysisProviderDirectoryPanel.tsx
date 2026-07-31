import { RelativeTime } from "../RelativeTime";

import {
  analysisProviderDiscoveryScope,
  analysisProviderItemsForScope,
  analysisProviderPageTarget,
  type AnalysisProviderDiscoveryState,
  type AnalysisProviderReadTarget
} from "./analysis-provider-discovery-state";
import {
  sameAnalysisProviderRequestScope,
  type AnalysisProviderRequestScope
} from "./analysis-provider-request-scope";
import { refreshTarget } from "./page-target";
import { referenceDisplayLabel } from "./reference-display";
import { PreviewFacts } from "./PreviewFacts";

export function AnalysisProviderDirectoryPanel({
  state,
  scope,
  onRead
}: {
  state: AnalysisProviderDiscoveryState;
  scope: AnalysisProviderRequestScope | undefined;
  onRead: (target: AnalysisProviderReadTarget) => void;
}) {
  const publishedScope = analysisProviderDiscoveryScope(state);
  const current = scope !== undefined &&
    publishedScope !== undefined &&
    sameAnalysisProviderRequestScope(publishedScope, scope);
  const providers = scope === undefined
    ? []
    : analysisProviderItemsForScope(state, scope);
  const running = current && state.status === "running";
  const page = current ? analysisProviderPageTarget(state) : undefined;
  const failure = current &&
    state.status !== "idle" &&
    state.status !== "running" &&
    state.status !== "success"
      ? providerDiscoveryFailureMessage(state)
      : null;
  return (
    <section
      className="workspace-panel"
      aria-label="Analysis provider directory"
    >
      <div className="job-list-controls">
        <div>
          <h3>Analysis providers</h3>
          <div id="analysis-provider-scope-status">
            {scope === undefined
              ? <p>Choose a project and Analysis kind before loading providers.</p>
              : <PreviewFacts layout="rows" facts={[
                { label: "Project", value: scope.projectRef },
                { label: "Analysis kind", value: scope.analysisKindRef }
              ]} />}
          </div>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={scope === undefined}
          aria-busy={running && state.loadingCursor === undefined}
          aria-describedby="analysis-provider-scope-status"
          onClick={() => {
            if (scope !== undefined) onRead(refreshTarget(scope));
          }}
        >
          {current && state.status !== "idle"
            ? "Refresh providers"
            : "Load providers"}
        </button>
      </div>
      <p>
        Entries are recent provider hello records. They do not establish current
        health, availability, capacity, or a recommendation.
      </p>
      {failure === null ? null : <p role="alert">{failure}</p>}
      {scope === undefined || (failure !== null && providers.length === 0)
        ? null
        : running && providers.length === 0 ? (
        <p role="status">Loading providers.</p>
      ) : state.status === "idle" || !current ? (
        null
      ) : providers.length === 0 ? (
        <p role="status">No recent provider hello records.</p>
      ) : (
        <ul className="provider-directory-list">
          {providers.map((provider) => (
            <li key={provider.providerRef}>
              <PreviewFacts layout="rows" facts={[
                {
                  label: "Provider",
                  value: referenceDisplayLabel(provider.providerRef, {
                    displayName: provider.displayName,
                    description: provider.providerDescription
                  })
                },
                { label: "Offering", value: provider.offeringDescription },
                {
                  label: "Last hello",
                  value: <RelativeTime timestamp={provider.lastHelloAt} />
                }
              ]} />
            </li>
          ))}
        </ul>
      )}
      {page === undefined ? null : (
        <button
          type="button"
          className="secondary-button"
          onClick={() => onRead(page)}
        >
          Load more providers
        </button>
      )}
    </section>
  );
}

function providerDiscoveryFailureMessage(
  state: Exclude<
    AnalysisProviderDiscoveryState,
    { status: "idle" | "running" | "success" }
  >
): string {
  if ("title" in state) {
    return `Provider discovery failed (${state.httpStatus}): ${state.title}`;
  }
  return state.status === "response-too-large"
    ? `${state.message} (${state.httpStatus})`
    : state.message;
}
