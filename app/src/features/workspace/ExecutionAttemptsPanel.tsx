import { PROVIDER_CONDITION_CATALOG } from "../../api/provider-condition-catalog";
import { RelativeTime } from "../RelativeTime";
import { AdmittedButton } from "../../ui/AdmittedButton";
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
import { stateDisplay } from "./state-display";

export type ExecutionAttemptsPanelActions = Readonly<{
  onRefresh: () => void;
  onContinue: () => void;
}>;

export type ExecutionAttemptsPanelProps = Readonly<{
  model: ExecutionAttemptsPanelModel;
  actions: ExecutionAttemptsPanelActions;
  manualReadStatus: SelectedJobManualReadStatus;
}>;

export function ExecutionAttemptsPanel({
  model,
  actions,
  manualReadStatus
}: ExecutionAttemptsPanelProps) {
  const readActions = selectedJobListReadActions(manualReadStatus, model);
  const scopeMessage = model.context.kind === "identity-conflict"
    ? <p id="execution-attempts-scope-status">Execution attempts are unavailable because identity details conflict for <strong>{model.context.jobRef}</strong>.</p>
    : model.context.kind === "no-job"
      ? <p id="execution-attempts-scope-status">No job selected.</p>
      : <PreviewFacts facts={[{
        label: "Job",
        value: <OpaqueIdentifier value={model.context.jobRef} label="Job reference" />
      }, ...(model.context.description === undefined ? [] : [{
        label: "Description",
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
        <AdmittedButton
          className="secondary-button"
          blocked={readActions.refresh.blocked}
          busy={readActions.refresh.busy}
          aria-label="Refresh execution attempts"
          aria-describedby="execution-attempts-scope-status"
          onClick={actions.onRefresh}
        >
          Refresh
        </AdmittedButton>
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
              <button
                type="button"
                className="secondary-button"
                disabled={readActions.failure!.blocked}
                aria-busy={readActions.failure!.busy}
                onClick={model.body.failure.command === "continue"
                  ? actions.onContinue
                  : actions.onRefresh}
              >
                {model.body.failure.label}
              </button>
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
            <button
              type="button"
              className="secondary-button"
              disabled={readActions.continuation!.blocked}
              aria-busy={readActions.continuation!.busy}
              onClick={actions.onContinue}
            >
              Load more execution attempts
            </button>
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
      label: "State",
      value: <StatusDisplay {...stateDisplay(attempt.state)} />
    },
    { label: "Provider", value: attempt.providerRef },
    { label: "Started", value: <RelativeTime timestamp={attempt.startedAt} /> },
    { label: "Updated", value: <RelativeTime timestamp={attempt.updatedAt} /> },
    {
      label: "Attempt reference",
      value: <OpaqueIdentifier value={attempt.executionAttemptRef} label="execution attempt reference" />
    },
    ...(attempt.providerEvidence.kind === "none-reported"
      ? [{ label: "Provider condition", value: attempt.providerEvidence.message }]
      : attempt.providerEvidence.kind === "condition"
        ? [
            { label: "Provider condition code", value: <code>{attempt.providerEvidence.code}</code> },
            ...(explanation === undefined ? [] : [
              { label: "Provider condition", value: explanation.message },
              { label: "Next action", value: explanation.next_action }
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
