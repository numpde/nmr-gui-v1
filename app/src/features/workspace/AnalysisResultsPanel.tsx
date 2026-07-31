import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { AnalysisResultListItem } from "../../api/job-analysis-result-list";
import { useFocusOwnership } from "../focus-ownership";
import { RelativeTime } from "../RelativeTime";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { AdmittedButton } from "../../ui/AdmittedButton";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";
import { formatByteCount } from "../../ui/format-byte-count";
import {
  sameJobRequestScope
} from "./job-request-scope";
import {
  analysisResultPageTarget,
  analysisResultRequestScope,
  analysisResultReadRequestScope,
  analysisResultReadRetryTarget,
  analysisResultReadTarget,
  type AnalysisResultListState,
  type AnalysisResultPageTarget,
  type AnalysisResultReadTarget,
  type AnalysisResultReadState
} from "./analysis-result-state";
import { PreviewFacts } from "./PreviewFacts";
import { ResultPresentation } from "./result-presentation/ResultPresentation";
import type { SelectedJobResourceSelection } from "./selected-job-state";

type AnalysisResultsPanelProps = SelectedJobResourceSelection & {
  listState: AnalysisResultListState;
  readState: AnalysisResultReadState;
  onRefresh: () => void;
  onLoadMore: (target: AnalysisResultPageTarget) => void;
  onOpen: (target: AnalysisResultReadTarget) => void;
};

export function AnalysisResultsPanel({
  currentJobScope,
  identityConflictJobRef,
  listState,
  readState,
  onRefresh,
  onLoadMore,
  onOpen
}: AnalysisResultsPanelProps) {
  const selectedJobRef = currentJobScope?.jobRef ?? identityConflictJobRef ?? null;
  const readStatusRef = useRef<HTMLDivElement>(null);
  const readInitiatorRef = useRef<HTMLButtonElement | null>(null);
  const readFocusOwned = useFocusOwnership(readInitiatorRef, false);
  const listScope = analysisResultRequestScope(listState);
  const listCurrent =
    currentJobScope !== undefined &&
    listScope !== undefined &&
    sameJobRequestScope(listScope, currentJobScope);
  const visibleListState: AnalysisResultListState = listCurrent
    ? listState
    : { status: "idle" };
  const readScope = analysisResultReadRequestScope(readState);
  const readCurrent =
    currentJobScope !== undefined &&
    readScope !== undefined &&
    sameJobRequestScope(readScope, currentJobScope);
  const visibleReadState: AnalysisResultReadState = readCurrent
    ? readState
    : { status: "idle" };
  const previousReadStatus = useRef<AnalysisResultReadState["status"] | null>(
    null
  );
  useEffect(() => {
    const previousStatus = previousReadStatus.current;
    previousReadStatus.current = visibleReadState.status;
    if (previousStatus === visibleReadState.status) return;
    if (visibleReadState.status === "idle") {
      readInitiatorRef.current = null;
      readFocusOwned.current = false;
      return;
    }
    if (
      (visibleReadState.status === "success" ||
        visibleReadState.status === "error") &&
      (readFocusOwned.current ||
        (previousStatus === null && document.activeElement === document.body))
    ) {
      readStatusRef.current?.focus();
    }
  }, [visibleReadState.status]);

  const results =
    visibleListState.status === "success" ||
    visibleListState.status === "running" ||
    visibleListState.status === "error"
      ? visibleListState.results
      : [];
  const nextCursor =
    visibleListState.status === "success"
      ? visibleListState.nextCursor
      : visibleListState.status === "running" &&
          visibleListState.loadingCursor !== undefined
        ? visibleListState.loadingCursor ?? null
        : null;
  const publishedPageTarget = analysisResultPageTarget(listState);
  const currentPageTarget = listCurrent ? publishedPageTarget : undefined;
  const pageActionDisabled = currentPageTarget === undefined;
  function currentResultReadTarget(
    item: AnalysisResultListItem
  ): AnalysisResultReadTarget | undefined {
    return listCurrent
      ? analysisResultReadTarget(listState, item)
      : undefined;
  }
  const publishedRetryTarget = analysisResultReadRetryTarget(listState, readState);
  const retryTarget = listCurrent ? publishedRetryTarget : undefined;
  const refreshBlocked = currentJobScope === undefined;

  return (
    <section className="workspace-panel" aria-label="Analysis results">
      <div className="analysis-results-heading">
        <div>
          <h3>Results</h3>
          <p id="analysis-results-scope-status">
            {identityConflictJobRef !== undefined
              ? <>
                  Results are unavailable because identity details conflict for
                  {" "}<strong>{identityConflictJobRef}</strong>.
                </>
              : selectedJobRef === null
              ? "No job selected."
              : <>Selected Job: <strong>{selectedJobRef}</strong></>}
          </p>
        </div>
        <AdmittedButton
          className="secondary-button"
          blocked={refreshBlocked}
          busy={
            visibleListState.status === "running" &&
            visibleListState.loadingCursor === undefined
          }
          aria-describedby="analysis-results-scope-status"
          onClick={onRefresh}
        >
          {visibleListState.status === "idle"
            ? "Load results"
            : "Refresh results"}
        </AdmittedButton>
      </div>

      {visibleListState.status === "error" ? (
        <div className="result-recovery">
          <p className="message-error" role="alert">
            {visibleListState.message}
          </p>
          <button
            type="button"
            className="secondary-button"
            disabled={!listCurrent}
            onClick={() => {
              if (!listCurrent) return;
              if (visibleListState.retryCursor === undefined) {
                onRefresh();
                return;
              }
              if (currentPageTarget !== undefined) {
                onLoadMore(currentPageTarget);
              }
            }}
          >
            {visibleListState.retryCursor !== undefined
              ? "Retry loading more results"
              : "Load results again"}
          </button>
        </div>
      ) : null}
      {visibleListState.status === "idle" ? null : (
        <>
          {visibleListState.status === "running" &&
          visibleListState.loadingCursor !== undefined ? (
            <p role="status">
              Loading more results. {results.length} already loaded.
            </p>
          ) : visibleListState.status === "running" && results.length === 0 ? (
            <p role="status">Loading results.</p>
          ) : visibleListState.status === "success" && results.length === 0 ? (
            <p role="status">No results.</p>
          ) : visibleListState.status === "error" && results.length === 0 ? null : (
            <p role="status">
              {visibleListState.status === "running"
                ? `Refreshing results. ${results.length} previously loaded result${results.length === 1 ? " remains" : "s remain"} visible.`
                : visibleListState.status === "error"
                  ? `${results.length} previously loaded result${results.length === 1 ? " remains" : "s remain"} visible.`
                  : `${results.length} result${results.length === 1 ? "" : "s"}.`}
            </p>
          )}
          {results.length > 0 ? (
            <ul className="analysis-result-list">
              {results.map((result) => (
                <li key={result.analysisResultRef}>
                  <div className="analysis-result-summary">
                    <PreviewFacts layout="rows" facts={[
                      {
                        label: "Created",
                        value: <RelativeTime timestamp={result.createdAt} />
                      },
                      { label: "Provider", value: result.providerRef },
                      { label: "Schema ID", value: result.resultSchemaId },
                      {
                        label: "Size",
                        value: formatByteCount(result.resultByteLength)
                      },
                      {
                        label: "Execution attempt",
                        value: <OpaqueIdentifier
                          value={result.executionAttemptRef}
                          label="execution attempt reference"
                        />
                      },
                      {
                        label: "Result reference",
                        value: <OpaqueIdentifier
                          value={result.analysisResultRef}
                          label="result reference"
                        />
                      },
                      {
                        label: "SHA-256",
                        value: <OpaqueIdentifier
                          value={result.resultFingerprint}
                          label="result SHA-256"
                        />
                      }
                    ]} />
                    <button
                      type="button"
                      className="secondary-button"
                      aria-label={`View result ${result.analysisResultRef} from ${result.providerRef}`}
                      disabled={
                        visibleReadState.status === "running" ||
                        currentResultReadTarget(result) === undefined
                      }
                      onClick={(event) => {
                        const target = currentResultReadTarget(result);
                        if (target === undefined) return;
                        readInitiatorRef.current = event.currentTarget;
                        readFocusOwned.current = true;
                        onOpen(target);
                      }}
                    >
                      View result
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
          {nextCursor !== null ? (
            <button
              type="button"
              className="secondary-button"
              disabled={pageActionDisabled}
              aria-busy={visibleListState.status === "running"}
              onClick={() => {
                if (
                  listCurrent &&
                  visibleListState.status !== "running"
                ) {
                  if (currentPageTarget !== undefined) {
                    onLoadMore(currentPageTarget);
                  }
                }
              }}
            >
              Load more results
            </button>
          ) : null}
        </>
      )}

      <ResultReadView
        state={visibleReadState}
        statusRef={readStatusRef}
        retryTarget={retryTarget}
        onRetry={(read, initiator) => {
          readInitiatorRef.current = initiator;
          readFocusOwned.current = true;
          onOpen(read);
        }}
      />
    </section>
  );
}

function ResultReadView({
  state,
  statusRef,
  retryTarget,
  onRetry
}: {
  state: AnalysisResultReadState;
  statusRef: RefObject<HTMLDivElement>;
  retryTarget: AnalysisResultReadTarget | undefined;
  onRetry: (
    read: AnalysisResultReadTarget,
    initiator: HTMLButtonElement
  ) => void;
}) {
  if (state.status === "idle") return null;
  if (state.status === "running") {
    return <p role="status">Loading and verifying result.</p>;
  }
  if (state.status === "error") {
    return (
      <div
        ref={statusRef}
        tabIndex={-1}
        role="alert"
        className="result-recovery"
      >
        <p className="message-error">{state.message}</p>
        <button
          type="button"
          className="secondary-button"
          disabled={retryTarget === undefined}
          onClick={(event) => {
            if (retryTarget !== undefined) onRetry(retryTarget, event.currentTarget);
          }}
        >
          Retry selected result
        </button>
      </div>
    );
  }
  const { response } = state;
  return (
    <div
      ref={statusRef}
      tabIndex={-1}
      role="group"
      aria-label="Result display"
      className="result-display"
    >
      <FeatureErrorBoundary
        key={response.analysisResultRef}
        label="Result display"
        retryLabel="Retry result rendering"
      >
        <ResultPresentation response={response} />
      </FeatureErrorBoundary>
    </div>
  );
}
