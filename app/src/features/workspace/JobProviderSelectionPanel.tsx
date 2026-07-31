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
import { referenceDisplayLabel } from "./reference-display";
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
  const availableProvidersByRef = new Map(
    availableProviders.map((provider) => [provider.providerRef, provider])
  );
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
      className="workspace-panel"
      aria-label="Selected Analysis providers"
    >
      <div className="job-list-controls">
        <div>
          <h3>Analysis providers</h3>
          <p id="job-provider-selection-scope">
            {identityConflictJobRef !== undefined
              ? <>
                  Provider selection is unavailable because identity details
                  conflict for <strong>{identityConflictJobRef}</strong>.
                </>
              : scope === undefined
                ? "No job selected."
              : scope.jobRef}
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
            ? "Load provider selection"
            : "Refresh provider selection"}
        </button>
      </div>
      <p role="status" className="message-hint">
        {scope === undefined
          ? "No job selected."
          : current
            ? reading
              ? "Loading provider selection."
              : providerRefs === undefined
                ? "Load provider selection before editing provider assignments."
                : providerRefs.length === 0
                  ? "No providers selected for new work."
                  : "Provider selection is available."
            : "Provider selection is unavailable for the current context."}
      </p>
      {current && state.status === "read-failed" ? (
        <p role="alert">{state.failure.message}</p>
      ) : null}
      {providerRefs === undefined || providerRefs.length === 0 ? null : (
        <ul>
          {providerRefs.map((providerRef) => (
            <li key={providerRef}>
              {providerSelectionLabel(
                providerRef,
                availableProvidersByRef.get(providerRef)
              )}
            </li>
          ))}
        </ul>
      )}
      {current && state.status !== "idle" ? (
        <ProviderSelectionUpdateControls
          state={state}
          availableProviders={availableProvidersByRef}
          onBeginEdit={onBeginEdit}
          onSetDraft={onSetDraft}
          onPreview={onPreview}
          onCancelEdit={onCancelEdit}
          onConfirm={onConfirm}
        />
      ) : null}
      {current && state.status === "unconfirmed" ? (
        <ProviderSelectionUncertainty
          state={state}
          currentScope={scope}
          availableProviders={availableProvidersByRef}
        />
      ) : recovery === null ? null : (
        <ProviderSelectionUncertainty
          state={recovery}
          currentScope={scope}
          availableProviders={availableProvidersByRef}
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
  availableProviders: ReadonlyMap<ProviderRef, AnalysisProviderListItem>;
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
      <div className="job-description-editor">
        <h4>Providers for new work</h4>
        {candidates.length === 0 ? (
          <p>Load the provider directory before choosing a provider.</p>
        ) : candidates.map(({
          providerRef,
          displayName,
          providerDescription,
          advertised
        }) => (
          <label key={providerRef} className="job-list-option">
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
              {providerSelectionLabel(providerRef, {
                displayName,
                providerDescription
              })}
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
            Review changes
          </button>
          <button type="button" className="secondary-button" onClick={onCancelEdit}>
            Cancel editing
          </button>
        </div>
      </div>
    );
  }
  if (state.status === "preview-replace" || state.status === "preview-clear") {
    const clearing = state.status === "preview-clear";
    return (
      <section aria-label="Provider selection confirmation">
        <h4>{clearing ? "Confirm no providers" : "Confirm changes"}</h4>
        <SelectionComparison
          current={state.currentProviderRefs}
          intended={state.intendedProviderRefs}
          availableProviders={availableProviders}
        />
        {clearing ? (
          <p role="alert">
            No new work will be assigned to a provider. Existing attempts and
            results are unchanged.
          </p>
        ) : null}
        <div className="workflow-actions">
          <button type="button" className="primary-button" onClick={onConfirm}>
            {clearing ? "Confirm no providers" : "Confirm changes"}
          </button>
          <button type="button" className="secondary-button" onClick={onCancelEdit}>
            Back to editing
          </button>
        </div>
      </section>
    );
  }
  if (state.status === "preparing") {
    return <p role="status">Preparing provider selection update.</p>;
  }
  if (state.status === "running") {
    return <p role="status">Updating provider selection.</p>;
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
        <p role="alert">
          Provider selection was not changed (HTTP {state.outcome.httpStatus}).
        </p>
        <EditSelectionButton disabled={updatesBlocked} onClick={onBeginEdit} />
      </div>
    );
  }
  if (state.status === "observed") {
    return (
      <div>
        <p role="status">
          Current selection {jobProviderSelectionComparison(state) === "matches-intended"
            ? "matches the requested update"
            : "differs from the requested update"}.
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
  intended,
  availableProviders
}: {
  current: readonly ProviderRef[];
  intended: readonly ProviderRef[];
  availableProviders: ReadonlyMap<ProviderRef, AnalysisProviderListItem>;
}) {
  return (
    <PreviewFacts facts={[
      {
        label: "Current",
        value: providerSetText(current, availableProviders)
      },
      {
        label: "Intended",
        value: providerSetText(intended, availableProviders)
      }
    ]} />
  );
}

function providerCandidates(
  state: Extract<JobProviderSelectionWorkflow, { status: "draft" }>,
  availableProviders: ReadonlyMap<ProviderRef, AnalysisProviderListItem>
) {
  // Keep selected refs visible even when the current directory page does not
  // advertise them; absence from hello records is not removal authority.
  const refs = new Set<ProviderRef>([
    ...state.currentProviderRefs,
    ...state.draftProviderRefs,
    ...availableProviders.keys()
  ]);
  return [...refs].sort().map((providerRef) => ({
    providerRef,
    displayName: availableProviders.get(providerRef)?.displayName,
    providerDescription: availableProviders.get(providerRef)?.providerDescription,
    advertised: availableProviders.has(providerRef)
  }));
}

function sameProviderRefs(
  left: readonly ProviderRef[],
  right: readonly ProviderRef[]
): boolean {
  return left.length === right.length &&
    left.every((providerRef, index) => providerRef === right[index]);
}

function providerSelectionLabel(
  providerRef: ProviderRef,
  provider: Partial<Pick<
    AnalysisProviderListItem,
    "displayName" | "providerDescription"
  >> | undefined
) {
  return referenceDisplayLabel(providerRef, {
    displayName: provider?.displayName,
    description: provider?.providerDescription
  });
}

function providerSetText(
  providerRefs: readonly ProviderRef[],
  availableProviders: ReadonlyMap<ProviderRef, AnalysisProviderListItem>
): string {
  const providerText = providerRefs.map((providerRef) => providerSelectionLabel(
    providerRef,
    availableProviders.get(providerRef)
  ));
  return providerRefs.length === 0 ? "Empty provider set" : providerText.join(", ");
}

function ProviderSelectionUncertainty({
  state,
  currentScope,
  availableProviders,
  retained = false
}: {
  state: JobProviderSelectionUnconfirmed;
  currentScope: JobRequestScope | undefined;
  availableProviders: ReadonlyMap<ProviderRef, AnalysisProviderListItem>;
  retained?: boolean;
}) {
  const selected = currentScope !== undefined &&
    sameJobProviderSelectionResource(state.scope, currentScope);
  return (
    <section aria-label="Unconfirmed provider selection">
      <h4>{retained ? "Previous update unconfirmed" : "Update unconfirmed"}</h4>
      <p>{state.outcome.message}</p>
      {state.lastReadFailure === undefined ? null : (
        <p role="alert">Latest load failed: {state.lastReadFailure.message}</p>
      )}
      <p>
        Job: <strong>{state.scope.jobRef}</strong>. Intended provider set:
      </p>
      {state.intendedProviderRefs.length === 0 ? (
        <p>Empty provider set.</p>
      ) : (
        <ul>
          {state.intendedProviderRefs.map((providerRef) => (
            <li key={providerRef}>
              {providerSelectionLabel(providerRef, availableProviders.get(providerRef))}
            </li>
          ))}
        </ul>
      )}
      {retained ? (
        <PreviewFacts facts={[
          { label: "API origin", value: state.scope.apiOrigin },
          { label: "Project", value: state.scope.projectRef },
          { label: "Signed by", value: state.scope.principalRef }
        ]} />
      ) : null}
      {selected ? (
        <p>
          Load the current provider selection before making another change.
        </p>
      ) : (
        <p>
          Restore this API origin, use a credential authorized for this Project,
          then select this Job and load its current provider selection. No retry
          is automatic.
        </p>
      )}
    </section>
  );
}
