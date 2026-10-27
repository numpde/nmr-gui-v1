import { ResourceRefreshButton } from "./ResourceRefreshButton";
import type { RefreshableResource } from "./refreshable-resource";
import { SymbolButton } from "../../ui/SymbolButton";
import { PROVIDER_CONDITION_CATALOG } from "../../api/provider-condition-catalog";
import { NO_PROVIDER_CONDITION_MESSAGE } from "./provider-condition-presentation";
import { RelativeTime } from "../RelativeTime";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { StatusDisplay } from "../../ui/StatusDisplay";
import { PreviewFacts } from "./PreviewFacts";
import { LastRefreshed } from "./LastRefreshed";
import type {
  ExecutionAttemptItemView,
  ExecutionAttemptsPanelModel
} from "./execution-attempts-panel-model";
import { selectedJobListReadActions } from "./selected-job-manual-read-action";
import type { SelectedJobManualReadStatus } from "./workspace-view";
import { stateDisplay } from "../../ui/state-display";
import { JOB_MESSAGES } from "./job-presentation";
import { METADATA_LABELS, REFERENCE_LABELS, RESOURCE_LABELS } from "../../ui/resource-presentation";

export type ExecutionAttemptsPanelActions = Readonly<{
  onRefresh: () => void;
  onContinue: () => void;
}>;

export type ExecutionAttemptsPanelProps = Readonly<{
  refreshResource: RefreshableResource;
  model: ExecutionAttemptsPanelModel;
  actions: ExecutionAttemptsPanelActions;
  manualReadStatus: SelectedJobManualReadStatus;
}>;

export function ExecutionAttemptsPanel({ refreshResource,
  model,
  actions,
  manualReadStatus
}: ExecutionAttemptsPanelProps) {
  const readActions = selectedJobListReadActions(manualReadStatus, model);
  const scopeMessage = model.context.kind === "identity-conflict"
    ? <p id="execution-attempts-scope-status">Execution attempts are unavailable because identity details conflict for <strong>{model.context.jobRef}</strong>.</p>
    : model.context.kind === "no-job"
      ? <p id="execution-attempts-scope-status">{JOB_MESSAGES.noSelection}</p>
      : <PreviewFacts facts={[{
        label: RESOURCE_LABELS.job,
        value: <OpaqueIdentifier value={model.context.jobRef} label={REFERENCE_LABELS.job} />
      }, ...(model.context.description === undefined ? [] : [{
        label: METADATA_LABELS.description,
        value: <span className="job-description">{model.context.description}</span>
      }])]} />;
  return (
    <section className="workspace-panel" aria-label="Execution attempts">
      <div className="analysis-results-heading">
        <div className="workspace-panel-heading">
          <h3>Execution attempts</h3>
          <div id={model.context.kind === "job"
            ? "execution-attempts-scope-status"
            : undefined}>{scopeMessage}</div>
          <LastRefreshed timestamp={model.header.lastRefreshedAt} />
        </div>
        <ResourceRefreshButton
          label="Refresh execution attempts"
          className="secondary-button"
          aria-describedby="execution-attempts-scope-status"
          disabled={readActions.refresh.busy}
          busy={readActions.refresh.busy}
          blocked={readActions.refresh.blocked} resource={refreshResource}
        />
      </div>

      <p className="message-hint">
        A provider condition is the latest temporary-unavailability report
        accepted by the API. It does not prove current provider health or
        availability.
      </p>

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
              {model.body.items.map((attempt) => (
                <li key={attempt.executionAttemptRef}>
                  <ExecutionAttemptSummary attempt={attempt} />
                </li>
              ))}
            </ul>
          ) : null}
          {model.body.continuation === null ? null : (
            <SymbolButton
              label="Load more execution attempts"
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
    </section>
  );
}

function ExecutionAttemptSummary({
  attempt
}: {
  attempt: ExecutionAttemptItemView;
}) {
  const explanation = attempt.providerEvidence.kind === "condition"
    ? PROVIDER_CONDITION_CATALOG.get(attempt.providerEvidence.code) : undefined;
  const facts = [
    {
      label: METADATA_LABELS.state,
      value: <StatusDisplay {...stateDisplay(attempt.state)} />
    },
    { label: RESOURCE_LABELS.provider, value: attempt.providerRef },
    { label: METADATA_LABELS.started, value: <RelativeTime timestamp={attempt.startedAt} /> },
    { label: METADATA_LABELS.updated, value: <RelativeTime timestamp={attempt.updatedAt} /> },
    {
      label: "Attempt reference",
      value: <OpaqueIdentifier value={attempt.executionAttemptRef} label={REFERENCE_LABELS.attemptValue} />
    },
    ...(attempt.providerEvidence.kind === "none-reported"
      ? [{ label: "Provider condition", value: NO_PROVIDER_CONDITION_MESSAGE }]
      : attempt.providerEvidence.kind === "condition"
        ? [
            { label: "Provider condition code", value: <code>{attempt.providerEvidence.code}</code> },
            ...(explanation === undefined ? [] : [
              { label: "Provider condition", value: explanation.message },
              { label: METADATA_LABELS.nextAction, value: explanation.next_action }
            ]),
            { label: "Condition accepted", value: <RelativeTime timestamp={attempt.providerEvidence.observedAt} /> }
          ]
        : attempt.providerEvidence.kind === "failure"
          ? [
              { label: "Provider failure code", value: <code>{attempt.providerEvidence.code}</code> },
              {
                label: "Provider failure message",
                value: attempt.providerEvidence.message,
                valueClassName: "provider-failure-message"
              }
            ]
          : [])
  ];
  return <div className="analysis-result-summary"><PreviewFacts facts={facts} /></div>;
}
