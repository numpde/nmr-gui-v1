/** Presents explicit operator controls and literal execution-attempt evidence. */
import type { ExecutionAttemptListItem } from "../../api/job-execution-attempt-list";
import { RelativeTime } from "../RelativeTime";
import { AdmittedButton } from "../../ui/AdmittedButton";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { sameJobRequestScope } from "./job-request-scope";
import {
  executionAttemptPageTarget,
  executionAttemptRequestScope,
  type ExecutionAttemptListState,
  type ExecutionAttemptPageTarget
} from "./execution-attempt-list-state";
import type { SelectedJobResourceSelection } from "./selected-job-state";

type ExecutionAttemptsPanelProps = SelectedJobResourceSelection & {
  listState: ExecutionAttemptListState;
  onRefresh: () => void;
  onLoadMore: (target: ExecutionAttemptPageTarget) => void;
};

export function ExecutionAttemptsPanel({
  currentJobScope,
  identityConflictJobRef,
  listState,
  onRefresh,
  onLoadMore
}: ExecutionAttemptsPanelProps) {
  const selectedJobRef = currentJobScope?.jobRef ?? identityConflictJobRef ?? null;
  const listScope = executionAttemptRequestScope(listState);
  const listCurrent = currentJobScope !== undefined &&
    listScope !== undefined &&
    sameJobRequestScope(listScope, currentJobScope);
  const visibleState: ExecutionAttemptListState = listCurrent
    ? listState
    : { status: "idle" };
  const attempts = visibleState.status === "idle" ? [] : visibleState.attempts;
  const currentPageTarget = listCurrent
    ? executionAttemptPageTarget(listState)
    : undefined;
  const loadingRefresh = visibleState.status === "running" &&
    visibleState.loadingCursor === undefined;
  const nextCursor = visibleState.status === "success"
    ? visibleState.nextCursor
    : visibleState.status === "running"
      ? visibleState.loadingCursor ?? null
      : null;

  return (
    <section className="workspace-panel" aria-label="Execution attempts">
      <div className="analysis-results-heading">
        <div>
          <h3>Execution attempts</h3>
          <p id="execution-attempts-scope-status">
            {identityConflictJobRef !== undefined
              ? <>
                  Execution attempts are unavailable because identity details
                  conflict for <strong>{identityConflictJobRef}</strong>.
                </>
              : selectedJobRef === null
                ? "Select a Job to inspect its execution attempts."
                : <>Selected Job: <strong>{selectedJobRef}</strong></>}
          </p>
        </div>
        <AdmittedButton
          className="secondary-button"
          blocked={currentJobScope === undefined}
          busy={loadingRefresh}
          aria-describedby="execution-attempts-scope-status"
          onClick={onRefresh}
        >
          {visibleState.status === "idle"
            ? "Read execution attempts"
            : "Refresh execution attempts"}
        </AdmittedButton>
      </div>

      <p className="secondary-copy">
        A provider condition is its last accepted retryable-unavailability
        observation. It is not a provider health or availability check.
      </p>

      {visibleState.status === "error" ? (
        <div className="result-recovery">
          <p className="message-error" role="alert">{visibleState.message}</p>
          <button
            type="button"
            className="secondary-button"
            disabled={!listCurrent}
            onClick={() => {
              if (!listCurrent) return;
              if (
                visibleState.cause === "request-failure" &&
                visibleState.retryCursor !== undefined &&
                currentPageTarget !== undefined
              ) {
                onLoadMore(currentPageTarget);
                return;
              }
              onRefresh();
            }}
          >
            {visibleState.cause === "request-failure" &&
            visibleState.retryCursor !== undefined
              ? "Retry loading attempts"
              : "Read execution attempts again"}
          </button>
        </div>
      ) : null}

      {visibleState.status === "idle" ? (
        identityConflictJobRef === undefined
          ? <p role="status">Execution attempts have not been read.</p>
          : null
      ) : visibleState.status === "running" && attempts.length === 0 ? (
        <p role="status">Reading execution attempts.</p>
      ) : visibleState.status === "success" && attempts.length === 0 ? (
        <p role="status">No execution attempts were returned.</p>
      ) : visibleState.status === "error" && attempts.length === 0 ? null : (
        <>
          <p role="status">
            {visibleState.status === "running" &&
            visibleState.loadingCursor !== undefined
              ? `Loading more execution attempts; ${attempts.length} shown.`
              : visibleState.status === "running"
                ? `Refreshing execution attempts; ${attempts.length} retained.`
                : visibleState.status === "error"
                  ? `${attempts.length} retained execution attempt${attempts.length === 1 ? "" : "s"} shown.`
                  : `${attempts.length} execution attempt${attempts.length === 1 ? "" : "s"} shown.`}
          </p>
          <ul className="analysis-result-list">
            {attempts.map((attempt) => (
              <li key={attempt.executionAttemptRef}>
                <ExecutionAttemptSummary attempt={attempt} />
              </li>
            ))}
          </ul>
          {nextCursor !== null ? (
            <button
              type="button"
              className="secondary-button"
              disabled={currentPageTarget === undefined}
              aria-busy={visibleState.status === "running"}
              onClick={() => {
                if (currentPageTarget !== undefined) onLoadMore(currentPageTarget);
              }}
            >
              Load more execution attempts
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

function ExecutionAttemptSummary({
  attempt
}: {
  attempt: ExecutionAttemptListItem;
}) {
  return (
    <div className="analysis-result-summary">
      <dl>
        <div><dt>State</dt><dd>{attempt.state}</dd></div>
        <div><dt>Provider</dt><dd>{attempt.providerRef}</dd></div>
        <div><dt>Started</dt><dd><RelativeTime timestamp={attempt.startedAt} /></dd></div>
        <div><dt>Updated</dt><dd><RelativeTime timestamp={attempt.updatedAt} /></dd></div>
        <div>
          <dt>Attempt reference</dt>
          <dd>
            <OpaqueIdentifier
              value={attempt.executionAttemptRef}
              label="execution attempt reference"
            />
          </dd>
        </div>
        {attempt.state === "in_progress" ? (
          attempt.providerCondition === null
            ? <div><dt>Provider condition</dt><dd>None reported</dd></div>
            : <>
                <div>
                  <dt>Provider condition code</dt>
                  <dd><code>{attempt.providerCondition.code}</code></dd>
                </div>
                <div>
                  <dt>Condition accepted</dt>
                  <dd><RelativeTime timestamp={attempt.providerCondition.observedAt} /></dd>
                </div>
              </>
        ) : null}
        {attempt.state === "failed" ? (
          <>
            <div>
              <dt>Provider failure code</dt>
              <dd><code>{attempt.providerFailure.code}</code></dd>
            </div>
            <div>
              <dt>Provider failure message</dt>
              <dd className="provider-failure-message">
                {attempt.providerFailure.message}
              </dd>
            </div>
          </>
        ) : null}
      </dl>
    </div>
  );
}
