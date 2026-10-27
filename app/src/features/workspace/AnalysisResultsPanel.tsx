import { ResourceRefreshButton } from "./ResourceRefreshButton";
import type { RefreshableResource } from "./refreshable-resource";
import { SymbolButton } from "../../ui/SymbolButton";
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { useFocusOwnership } from "../focus-ownership";
import { RelativeTime } from "../RelativeTime";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";
import { PreviewFacts } from "./PreviewFacts";
import { LastRefreshed } from "./LastRefreshed";
import { ResultPresentation } from "./result-presentation/ResultPresentation";
import type {
  AnalysisResultItemView,
  AnalysisResultReadView,
  AnalysisResultsPanelModel
} from "./analysis-results-panel-model";
import { selectedJobListReadActions } from "./selected-job-manual-read-action";
import type { SelectedJobManualReadStatus } from "./workspace-view";
import { RESULT_DIRECTORY_LABELS } from "./directory-presentation";
import { JOB_MESSAGES } from "./job-presentation";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";
import { ACTION_LABELS } from "../../ui/action-presentation";

export type AnalysisResultsPanelActions = Readonly<{
  onRefresh: () => void;
  onContinue: () => void;
  onOpen: (analysisResultRef: AnalysisResultItemView["analysisResultRef"]) => void;
  onRetryRead: () => void;
}>;

export type AnalysisResultsPanelProps = Readonly<{
  refreshResource: RefreshableResource;
  model: AnalysisResultsPanelModel;
  actions: AnalysisResultsPanelActions;
  manualReadStatus: SelectedJobManualReadStatus;
}>;

export function AnalysisResultsPanel({ refreshResource,
  model,
  actions,
  manualReadStatus
}: AnalysisResultsPanelProps) {
  const readActions = selectedJobListReadActions(manualReadStatus, model);
  const readStatusRef = useRef<HTMLDivElement>(null);
  const readInitiatorRef = useRef<HTMLButtonElement | null>(null);
  const readFocusOwned = useFocusOwnership(readInitiatorRef, false);
  const previousReadStatus = useRef<AnalysisResultReadView["kind"] | null>(null);
  useEffect(() => {
    const previousStatus = previousReadStatus.current;
    previousReadStatus.current = model.resultRead.kind;
    if (previousStatus === model.resultRead.kind) return;
    if (model.resultRead.kind === "idle") {
      readInitiatorRef.current = null;
      readFocusOwned.current = false;
      return;
    }
    if (
      (model.resultRead.kind === "success" || model.resultRead.kind === "error") &&
      (readFocusOwned.current ||
        (previousStatus === null && document.activeElement === document.body))
    ) {
      readStatusRef.current?.focus();
    }
  }, [model.resultRead.kind]);

  const scopeMessage = model.context.kind === "identity-conflict"
    ? <p id="analysis-results-scope-status">Results are unavailable because identity details conflict for <strong>{model.context.jobRef}</strong>.</p>
    : model.context.kind === "no-job"
      ? <p id="analysis-results-scope-status">{JOB_MESSAGES.noSelection}</p>
      : <PreviewFacts facts={[{
        label: RESOURCE_LABELS.job,
        value: <OpaqueIdentifier value={model.context.jobRef} label={REFERENCE_LABELS.job} />
      }, ...(model.context.description === undefined ? [] : [{
        label: METADATA_LABELS.description,
        value: <span className="job-description">{model.context.description}</span>
      }])]} />;
  return (
    <section className="workspace-panel" aria-label="Analysis results">
      <div className="analysis-results-heading">
        <div className="workspace-panel-heading">
          <h3>{RESOURCE_LABELS.results}</h3>
          <div id={model.context.kind === "job"
            ? "analysis-results-scope-status"
            : undefined}>{scopeMessage}</div>
          <LastRefreshed timestamp={model.header.lastRefreshedAt} />
        </div>
        <ResourceRefreshButton
          label={RESULT_DIRECTORY_LABELS.refresh}
          className="secondary-button"
          aria-describedby="analysis-results-scope-status"
          disabled={readActions.refresh.busy}
          busy={readActions.refresh.busy}
          blocked={readActions.refresh.blocked} resource={refreshResource}
        />
      </div>

      {model.body.kind === "idle" ? null : (
        <>
          {model.body.failure === null ? null : (
            <div className="result-recovery">
              <p className="message-error" role="alert">{model.body.failure.message}</p>
              <SymbolButton
                label={model.body.failure.label}
                symbol="↻"
                className="secondary-button"
                disabled={readActions.failure!.blocked}
                aria-busy={readActions.failure!.busy}
                busy={false}
                onClick={model.body.failure.command === "continue"
                  ? actions.onContinue
                  : actions.onRefresh}
              />
            </div>
          )}
          {model.body.statusMessage === null || model.body.statusMessage === ""
            ? null
            : <p role="status">{model.body.statusMessage}</p>}
          {model.body.items.length > 0 ? (
            <ul className="analysis-result-list">
              {model.body.items.map((result) => (
                <li key={result.analysisResultRef}>
                  <div className="analysis-result-summary">
                    <PreviewFacts facts={[
                      { label: METADATA_LABELS.created, value: <RelativeTime timestamp={result.createdAt} /> },
                      { label: RESOURCE_LABELS.provider, value: result.providerRef },
                      { label: "Schema ID", value: result.resultSchemaId },
                      { label: METADATA_LABELS.size, value: result.formattedByteLength },
                      {
                        label: "Execution attempt",
                        value: <OpaqueIdentifier value={result.executionAttemptRef} label={REFERENCE_LABELS.attemptValue} />
                      },
                      {
                        label: REFERENCE_LABELS.result,
                        value: <OpaqueIdentifier value={result.analysisResultRef} label={REFERENCE_LABELS.resultValue} />
                      },
                      {
                        label: METADATA_LABELS.sha256,
                        value: <OpaqueIdentifier value={result.resultFingerprint} label={REFERENCE_LABELS.resultHashValue} />
                      }
                    ]} />
                    <SymbolButton
                      label={`View result ${result.analysisResultRef} from ${result.providerRef}`}
                      symbol="→"
                      className="secondary-button"
                      disabled={result.openDisabled}
                      busy={false}
                      onClick={(event) => {
                        readInitiatorRef.current = event.currentTarget;
                        readFocusOwned.current = true;
                        actions.onOpen(result.analysisResultRef);
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          {model.body.continuation === null ? null : (
            <SymbolButton
              label={RESULT_DIRECTORY_LABELS.more}
              symbol="↓"
              className="secondary-button"
              disabled={readActions.continuation!.blocked}
              aria-busy={readActions.continuation!.busy}
              busy={false}
              onClick={actions.onContinue}
            />
          )}
        </>
      )}
      <ResultReadView
        view={model.resultRead}
        statusRef={readStatusRef}
        onRetry={() => {
          readInitiatorRef.current = document.activeElement instanceof HTMLButtonElement
            ? document.activeElement
            : null;
          readFocusOwned.current = true;
          actions.onRetryRead();
        }}
      />
    </section>
  );
}

function ResultReadView({
  view,
  statusRef,
  onRetry
}: {
  view: AnalysisResultReadView;
  statusRef: RefObject<HTMLDivElement>;
  onRetry: () => void;
}) {
  if (view.kind === "idle") return null;
  if (view.kind === "running") return <p role="status">{view.message}</p>;
  if (view.kind === "error") {
    return (
      <div ref={statusRef} tabIndex={-1} role="alert" className="result-recovery">
        <p className="message-error">{view.message}</p>
        <SymbolButton
          label="Retry selected result"
          symbol="↻"
          className="secondary-button"
          disabled={!view.retryEnabled}
          busy={false}
          onClick={onRetry}
        />
      </div>
    );
  }
  return (
    <div ref={statusRef} tabIndex={-1} role="group" aria-label={RESOURCE_LABELS.resultDisplay} className="result-display">
      <FeatureErrorBoundary key={view.source.analysisResultRef} label={RESOURCE_LABELS.resultDisplay} retryLabel={ACTION_LABELS.retryResultRendering}>
        <ResultPresentation source={view.source} />
      </FeatureErrorBoundary>
    </div>
  );
}
