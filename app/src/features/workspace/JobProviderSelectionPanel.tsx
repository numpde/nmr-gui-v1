import type { AnalysisProviderListItem } from "../../api/analysis-provider-list";
import type { ProviderRef } from "../../api/provider-ref";
import {
  jobProviderSelectionComparison,
  jobProviderSelectionWorkflowScope,
  sameJobProviderSelectionResource,
  type JobProviderSelectionUnconfirmed,
  type JobProviderSelectionWorkflow
} from "./job-provider-selection-workflow";
import {
  sameJobRequestScope,
  type JobRequestScope
} from "./job-request-scope";
import { PreviewFacts } from "./PreviewFacts";
import type { SelectedJobResourceSelection } from "./selected-job-state";

/**
 * Keeps provider reads and replacements operator-driven: edit, preview, and
 * confirmation precede PUT, while uncertain handoffs require an explicit GET.
 * Directory entries are candidates, never authority to remove a selected ref.
 */
export function JobProviderSelectionPanel({
  state,
  recovery,
  selection,
  availableProviders,
  updatesBlocked,
  onRead,
  onBeginEdit,
  onSetDraft,
  onPreview,
  onCancelEdit,
  onConfirm
}: {
  state: JobProviderSelectionWorkflow;
  recovery: JobProviderSelectionUnconfirmed | null;
  selection: SelectedJobResourceSelection;
  availableProviders: readonly AnalysisProviderListItem[];
  updatesBlocked: boolean;
  onRead: () => void;
  onBeginEdit: () => void;
  onSetDraft: (providerRefs: readonly ProviderRef[]) => void;
  onPreview: () => void;
  onCancelEdit: () => void;
  onConfirm: () => void;
}) {
  const { currentJobScope: scope, identityConflictJobRef } = selection;
  const publishedScope = jobProviderSelectionWorkflowScope(state);
  const current = scope !== undefined &&
    publishedScope !== undefined &&
    sameJobRequestScope(publishedScope, scope);
  const providerRefs = current && "currentProviderRefs" in state
    ? state.currentProviderRefs
    : undefined;
  const reading = current && state.status === "reading";
  const readBlocked = current && (
    state.status === "draft" ||
    state.status === "preview-replace" ||
    state.status === "preview-clear" ||
    state.status === "preparing" ||
    state.status === "preparation-failed" ||
    state.status === "running"
  );
  return (
    <section
      className="selected-job-panel"
      aria-label="Selected Job providers"
    >
      <div className="job-list-controls">
        <div>
          <h3>Job providers</h3>
          <p id="job-provider-selection-scope">
            {identityConflictJobRef !== undefined
              ? <>
                  Provider selection is unavailable because identity details
                  conflict for <strong>{identityConflictJobRef}</strong>.
                </>
              : scope === undefined
                ? "Select a Job before reading its provider selection."
              : <>Selected Job: <strong>{scope.jobRef}</strong>.</>}
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={scope === undefined || reading || readBlocked}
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
        reading ||
        identityConflictJobRef !== undefined ||
        (current && state.status === "read-failed") ? null : (
          <p role="status">
            Read the current provider selection to see which providers may
            receive new work.
          </p>
        )
      ) : providerRefs.length === 0 ? (
        <p role="status">No providers are selected for new work.</p>
      ) : (
        <ul>
          {providerRefs.map((providerRef) => (
            <li key={providerRef}>{providerRef}</li>
          ))}
        </ul>
      )}
      {current && state.status !== "idle" ? (
        <ProviderSelectionUpdateControls
          state={state}
          availableProviders={availableProviders}
          updatesBlocked={updatesBlocked}
          onBeginEdit={onBeginEdit}
          onSetDraft={onSetDraft}
          onPreview={onPreview}
          onCancelEdit={onCancelEdit}
          onConfirm={onConfirm}
        />
      ) : null}
      {current && state.status === "unconfirmed" ? (
        <ProviderSelectionUncertainty state={state} currentScope={scope} />
      ) : recovery === null ? null : (
        <ProviderSelectionUncertainty
          state={recovery}
          currentScope={scope}
          retained
        />
      )}
    </section>
  );
}

function ProviderSelectionUpdateControls({
  state,
  availableProviders,
  updatesBlocked,
  onBeginEdit,
  onSetDraft,
  onPreview,
  onCancelEdit,
  onConfirm
}: {
  state: Exclude<JobProviderSelectionWorkflow, { status: "idle" }>;
  availableProviders: readonly AnalysisProviderListItem[];
  updatesBlocked: boolean;
  onBeginEdit: () => void;
  onSetDraft: (providerRefs: readonly ProviderRef[]) => void;
  onPreview: () => void;
  onCancelEdit: () => void;
  onConfirm: () => void;
}) {
  if (state.status === "draft") {
    const candidates = providerCandidates(state, availableProviders);
    const changed = !sameProviderRefs(
      state.currentProviderRefs,
      state.draftProviderRefs
    );
    return (
      <fieldset>
        <legend>Providers for new work</legend>
        {candidates.length === 0 ? (
          <p>Load the provider directory before choosing a provider.</p>
        ) : candidates.map(({ providerRef, displayName, advertised }) => (
          <label key={providerRef} className="checkbox-row">
            <input
              type="checkbox"
              checked={state.draftProviderRefs.includes(providerRef)}
              onChange={(event) => {
                const next = event.target.checked
                  ? [...state.draftProviderRefs, providerRef]
                  : state.draftProviderRefs.filter((item) => item !== providerRef);
                onSetDraft(next);
              }}
            />
            <span>
              {displayName === undefined ? providerRef : `${displayName} (${providerRef})`}
              {!advertised && state.draftProviderRefs.includes(providerRef)
                ? " — selected; not currently advertised"
                : ""}
            </span>
          </label>
        ))}
        <div className="workflow-actions">
          <button
            type="button"
            className="secondary-button"
            disabled={state.draftProviderRefs.length === 0}
            onClick={() => onSetDraft([])}
          >
            Clear all
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={!changed}
            onClick={onPreview}
          >
            Preview replacement
          </button>
          <button type="button" className="secondary-button" onClick={onCancelEdit}>
            Cancel editing
          </button>
        </div>
      </fieldset>
    );
  }
  if (state.status === "preview-replace" || state.status === "preview-clear") {
    const clearing = state.status === "preview-clear";
    return (
      <section aria-label="Provider selection confirmation">
        <h4>{clearing ? "Confirm empty provider set" : "Confirm replacement"}</h4>
        <SelectionComparison
          current={state.currentProviderRefs}
          intended={state.intendedProviderRefs}
        />
        {clearing ? (
          <p role="alert">
            An empty provider set offers no new provider work. It does not
            revoke or stop existing Attempts.
          </p>
        ) : null}
        <div className="workflow-actions">
          <button type="button" className="primary-button" onClick={onConfirm}>
            {clearing ? "Confirm clearing selection" : "Confirm replacement"}
          </button>
          <button type="button" className="secondary-button" onClick={onCancelEdit}>
            Back to editing
          </button>
        </div>
      </section>
    );
  }
  if (state.status === "preparing") {
    return <p role="status">Signing the provider-set replacement.</p>;
  }
  if (state.status === "running") {
    return <p role="status">Waiting for the provider-set replacement response.</p>;
  }
  if (state.status === "preparation-failed") {
    return (
      <div>
        <p role="alert">{state.message}</p>
        <button type="button" className="secondary-button" onClick={onCancelEdit}>
          Return to confirmation
        </button>
      </div>
    );
  }
  if (state.status === "committed") {
    return (
      <div>
        <p role="status">Provider selection updated.</p>
        <EditSelectionButton disabled={updatesBlocked} onClick={onBeginEdit} />
      </div>
    );
  }
  if (state.status === "rejected") {
    return (
      <div>
        <p role="alert">Replacement rejected (HTTP {state.outcome.httpStatus}).</p>
        <EditSelectionButton disabled={updatesBlocked} onClick={onBeginEdit} />
      </div>
    );
  }
  if (state.status === "observed") {
    return (
      <div>
        <p role="status">
          Current selection {jobProviderSelectionComparison(state) === "matches-intended"
            ? "matches"
            : "differs from"} the unconfirmed request.
        </p>
        <EditSelectionButton disabled={updatesBlocked} onClick={onBeginEdit} />
      </div>
    );
  }
  if (state.status === "ready") {
    return <EditSelectionButton disabled={updatesBlocked} onClick={onBeginEdit} />;
  }
  return null;
}

function EditSelectionButton({
  disabled,
  onClick
}: {
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="secondary-button"
      disabled={disabled}
      onClick={onClick}
    >
      Edit provider selection
    </button>
  );
}

function SelectionComparison({
  current,
  intended
}: {
  current: readonly ProviderRef[];
  intended: readonly ProviderRef[];
}) {
  return (
    <PreviewFacts facts={[
      { label: "Current", value: providerSetText(current) },
      { label: "Intended", value: providerSetText(intended) }
    ]} />
  );
}

function providerCandidates(
  state: Extract<JobProviderSelectionWorkflow, { status: "draft" }>,
  availableProviders: readonly AnalysisProviderListItem[]
) {
  // Keep selected refs visible even when the current directory page does not
  // advertise them; absence from hello records is not removal authority.
  const available = new Map(
    availableProviders.map((provider) => [provider.providerRef, provider])
  );
  const refs = new Set<ProviderRef>([
    ...state.currentProviderRefs,
    ...state.draftProviderRefs,
    ...available.keys()
  ]);
  return [...refs].sort().map((providerRef) => ({
    providerRef,
    displayName: available.get(providerRef)?.displayName,
    advertised: available.has(providerRef)
  }));
}

function sameProviderRefs(
  left: readonly ProviderRef[],
  right: readonly ProviderRef[]
): boolean {
  return left.length === right.length &&
    left.every((providerRef, index) => providerRef === right[index]);
}

function providerSetText(providerRefs: readonly ProviderRef[]): string {
  return providerRefs.length === 0 ? "Empty provider set" : providerRefs.join(", ");
}

function ProviderSelectionUncertainty({
  state,
  currentScope,
  retained = false
}: {
  state: JobProviderSelectionUnconfirmed;
  currentScope: JobRequestScope | undefined;
  retained?: boolean;
}) {
  const selected = currentScope !== undefined &&
    sameJobProviderSelectionResource(state.scope, currentScope);
  return (
    <section aria-label="Unconfirmed provider selection">
      <h4>{retained ? "Retained uncertain update" : "Update unconfirmed"}</h4>
      <p>{state.outcome.message}</p>
      {state.lastReadFailure === undefined ? null : (
        <p role="alert">Latest read failed: {state.lastReadFailure.message}</p>
      )}
      <p>
        Job: <strong>{state.scope.jobRef}</strong>. Intended provider set:
      </p>
      {state.intendedProviderRefs.length === 0 ? (
        <p>Empty provider set.</p>
      ) : (
        <ul>
          {state.intendedProviderRefs.map((providerRef) => (
            <li key={providerRef}>{providerRef}</li>
          ))}
        </ul>
      )}
      {retained ? (
        <PreviewFacts facts={[
          { label: "API origin", value: state.scope.apiOrigin },
          { label: "Project", value: state.scope.projectRef },
          { label: "Handoff principal", value: state.scope.principalRef }
        ]} />
      ) : null}
      {selected ? (
        <p>
          Read the current selection explicitly to resolve this evidence.
          Provider replacements remain blocked until that read settles.
        </p>
      ) : (
        <p>
          Restore this API origin, use a credential authorized for this Project,
          then select this Job and read its current selection. No retry is automatic.
        </p>
      )}
    </section>
  );
}
