import {
  jobProviderSelectionWorkflowScope,
  type JobProviderSelectionWorkflow
} from "./job-provider-selection-workflow";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "./job-request-scope";

/**
 * Presents durable provider-selection evidence without reading it implicitly;
 * every API read begins with the operator button rendered here.
 */
export function JobProviderSelectionPanel({
  state,
  scope,
  onRead
}: {
  state: JobProviderSelectionWorkflow;
  scope: JobRequestScope | undefined;
  onRead: () => void;
}) {
  const publishedScope = jobProviderSelectionWorkflowScope(state);
  const current = scope !== undefined &&
    publishedScope !== undefined &&
    sameJobRequestScope(publishedScope, scope);
  const providerRefs = current && "currentProviderRefs" in state
    ? state.currentProviderRefs
    : undefined;
  const reading = current && state.status === "reading";
  return (
    <section
      className="selected-job-panel"
      aria-label="Selected Job providers"
    >
      <div className="job-list-controls">
        <div>
          <h3>Job providers</h3>
          <p id="job-provider-selection-scope">
            {scope === undefined
              ? "Select a Job before reading its provider selection."
              : <>Selected Job: <strong>{scope.jobRef}</strong>.</>}
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={scope === undefined || reading}
          aria-busy={reading}
          aria-describedby="job-provider-selection-scope"
          onClick={onRead}
        >
          {providerRefs === undefined
            ? "Read current selection"
            : "Refresh current selection"}
        </button>
      </div>
      {current && state.status === "read-failed" ? (
        <p role="alert">{state.failure.message}</p>
      ) : null}
      {reading ? (
        <p role="status">Reading the current provider selection.</p>
      ) : null}
      {providerRefs === undefined ? (
        reading || (current && state.status === "read-failed") ? null :
        <p role="status">The durable provider selection has not been read.</p>
      ) : providerRefs.length === 0 ? (
        <p role="status">No providers are selected for new work.</p>
      ) : (
        <ul>
          {providerRefs.map((providerRef) => (
            <li key={providerRef}>{providerRef}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
