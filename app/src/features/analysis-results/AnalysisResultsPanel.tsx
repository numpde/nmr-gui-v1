import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

import type { AnalysisResultListItem } from "../../api/job-analysis-result-list";
import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import type { JobRef } from "../../api/job-ref";
import { useFocusOwnership } from "../focus-ownership";
import {
  admitAnalysisResultPage,
  admitAnalysisResultRead,
  type AnalysisResultListState,
  type AnalysisResultPageTarget,
  type AnalysisResultReadTarget,
  type AnalysisResultReadState
} from "./analysis-result-state";

export function AnalysisResultsPanel({
  selectedJobRef,
  listState,
  readState,
  disabled,
  onRefresh,
  onLoadMore,
  onOpen
}: {
  selectedJobRef: JobRef | null;
  listState: AnalysisResultListState;
  readState: AnalysisResultReadState;
  disabled: boolean;
  onRefresh: () => void;
  onLoadMore: (target: AnalysisResultPageTarget) => void;
  onOpen: (target: AnalysisResultReadTarget) => void;
}) {
  const readStatusRef = useRef<HTMLDivElement>(null);
  const readInitiatorRef = useRef<HTMLButtonElement | null>(null);
  const readFocusOwned = useFocusOwnership(readInitiatorRef, false);
  const previousReadStatus = useRef<AnalysisResultReadState["status"] | null>(
    null
  );
  useEffect(() => {
    const previousStatus = previousReadStatus.current;
    previousReadStatus.current = readState.status;
    if (previousStatus === readState.status) return;
    if (readState.status === "idle") {
      readInitiatorRef.current = null;
      readFocusOwned.current = false;
      return;
    }
    if (
      (readState.status === "success" || readState.status === "error") &&
      (readFocusOwned.current ||
        (previousStatus === null && document.activeElement === document.body))
    ) {
      readStatusRef.current?.focus();
    }
  }, [readState.status]);

  const results =
    listState.status === "success" ||
    listState.status === "running" ||
    listState.status === "error"
      ? listState.results
      : [];
  const nextCursor =
    listState.status === "success"
      ? listState.nextCursor
      : listState.status === "running" && listState.loadingMore
        ? listState.loadingCursor ?? null
        : null;
  const listJobRef = listState.status === "idle" ? null : listState.jobRef;

  return (
    <section className="analysis-results-panel" aria-label="Analysis results">
      <div className="analysis-results-heading">
        <div>
          <h3>Accepted results</h3>
          <p>
            {selectedJobRef === null
              ? "Select a Job to inspect accepted results."
              : <>Selected Job: <strong>{selectedJobRef}</strong></>}
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={disabled || selectedJobRef === null || listState.status === "running"}
          onClick={onRefresh}
        >
          {listState.status === "running" && !listState.loadingMore
            ? "Refreshing results"
            : "Refresh results"}
        </button>
      </div>

      {listState.status === "error" ? (
        <div className="result-error">
          <p role="alert">{listState.message}</p>
          <button
            type="button"
            className="secondary-button"
            disabled={disabled || listState.jobRef !== selectedJobRef}
            onClick={() => {
              if (listState.jobRef !== selectedJobRef) return;
              if (listState.retryCursor === undefined) {
                onRefresh();
                return;
              }
              const target = admitAnalysisResultPage(
                listState,
                selectedJobRef,
                { jobRef: listState.jobRef, cursor: listState.retryCursor }
              );
              if (target !== undefined) onLoadMore(target);
            }}
          >
            Retry results
          </button>
        </div>
      ) : null}
      {listState.status === "idle" ? (
        <p role="status">Results have not been checked.</p>
      ) : listState.status === "running" && results.length === 0 ? (
        <p role="status">Checking for accepted results.</p>
      ) : listState.status === "success" && results.length === 0 ? (
        <p role="status">No accepted results yet.</p>
      ) : listState.status === "error" && results.length === 0 ? null : (
        <>
          <p role="status">
            {listState.status === "running" && listState.loadingMore
              ? `Loading more accepted results; ${results.length} shown.`
              : listState.status === "running"
                ? `Refreshing accepted results; ${results.length} previously verified shown.`
              : `${results.length} accepted result${results.length === 1 ? "" : "s"} shown.`}
          </p>
          <ul className="analysis-result-list">
            {results.map((result) => (
              <li key={result.analysisResultRef}>
                <div className="analysis-result-summary">
                  <dl>
                    <div><dt>Created</dt><dd>{result.createdAt}</dd></div>
                    <div><dt>Provider</dt><dd>{result.providerRef}</dd></div>
                    <div><dt>Schema</dt><dd>{result.resultSchemaId}</dd></div>
                    <div><dt>Size</dt><dd>{formatBytes(result.resultByteLength)}</dd></div>
                  </dl>
                  <button
                    type="button"
                    className="secondary-button"
                    aria-label={`Open result ${result.analysisResultRef} from ${result.providerRef}`}
                    disabled={
                      disabled ||
                      readState.status === "running" ||
                      listJobRef === null ||
                      admitAnalysisResultRead(
                        listState,
                        selectedJobRef,
                        { jobRef: listJobRef, item: result }
                      ) === undefined
                    }
                    onClick={(event) => {
                      if (listJobRef === null) return;
                      const admitted = admitAnalysisResultRead(
                        listState,
                        selectedJobRef,
                        { jobRef: listJobRef, item: result }
                      );
                      if (admitted === undefined) return;
                      readInitiatorRef.current = event.currentTarget;
                      readFocusOwned.current = true;
                      onOpen(admitted);
                    }}
                  >
                    Open result
                  </button>
                </div>
                <details>
                  <summary>Result identity and fingerprint</summary>
                  <dl>
                    <div><dt>Result reference</dt><dd>{result.analysisResultRef}</dd></div>
                    <div><dt>SHA-256</dt><dd>{result.resultFingerprint}</dd></div>
                  </dl>
                </details>
              </li>
            ))}
          </ul>
          {nextCursor !== null ? (
            <button
              type="button"
              className="secondary-button"
              disabled={disabled || listJobRef !== selectedJobRef}
              aria-disabled={
                disabled ||
                listJobRef !== selectedJobRef ||
                listState.status === "running"
              }
              onClick={() => {
                if (
                  listJobRef !== null &&
                  listState.status !== "running" &&
                  !disabled
                ) {
                  const target = admitAnalysisResultPage(
                    listState,
                    selectedJobRef,
                    { jobRef: listJobRef, cursor: nextCursor }
                  );
                  if (target !== undefined) onLoadMore(target);
                }
              }}
            >
              {listState.status === "running" ? "Loading more results" : "Load more results"}
            </button>
          ) : null}
        </>
      )}

      <ResultReadView
        state={readState}
        statusRef={readStatusRef}
        disabled={
          disabled ||
          (readState.status === "error" &&
            admitAnalysisResultRead(
              listState,
              selectedJobRef,
              { jobRef: readState.jobRef, item: readState.item }
            ) === undefined)
        }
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
  disabled,
  onRetry
}: {
  state: AnalysisResultReadState;
  statusRef: RefObject<HTMLDivElement>;
  disabled: boolean;
  onRetry: (
    read: AnalysisResultReadTarget,
    initiator: HTMLButtonElement
  ) => void;
}) {
  if (state.status === "idle") return null;
  if (state.status === "running") {
    return <p role="status">Reading and verifying selected result.</p>;
  }
  if (state.status === "error") {
    return (
      <div ref={statusRef} tabIndex={-1} role="alert" className="result-error">
        <p>{state.message}</p>
        <button
          type="button"
          className="secondary-button"
          disabled={disabled}
          onClick={(event) =>
            onRetry(
              { jobRef: state.jobRef, item: state.item },
              event.currentTarget
            )
          }
        >
          Retry selected result
        </button>
      </div>
    );
  }
  return <VerifiedResultView response={state.response} statusRef={statusRef} />;
}

function VerifiedResultView({
  response,
  statusRef
}: {
  response: JobAnalysisResultReadSuccess;
  statusRef: RefObject<HTMLDivElement>;
}) {
  const preview = resultPreview(response.canonicalResultBytes);
  const [download, setDownload] = useState<{
    source: Uint8Array;
    kind: "json" | "binary";
    url: string | null;
  }>();
  useEffect(() => {
    if (typeof URL.createObjectURL !== "function") {
      setDownload({
        source: response.canonicalResultBytes,
        kind: preview.kind,
        url: null
      });
      return;
    }
    const bytes = new Uint8Array(response.canonicalResultBytes.byteLength);
    bytes.set(response.canonicalResultBytes);
    const url = URL.createObjectURL(
      new Blob([bytes.buffer], {
        type: preview.kind === "json" ? "application/json" : "application/octet-stream"
      })
    );
    setDownload({
      source: response.canonicalResultBytes,
      kind: preview.kind,
      url
    });
    return () => {
      if (typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(url);
    };
  }, [response.canonicalResultBytes, preview.kind]);
  const downloadUrl =
    download?.source === response.canonicalResultBytes &&
    download.kind === preview.kind
      ? download.url
      : undefined;
  const filename = verifiedResultFilename(response, preview.kind);
  return (
    <div ref={statusRef} tabIndex={-1} className="result-read-view">
      <p role="status">Integrity verified. SHA-256 and byte length match.</p>
      {preview.kind === "json" ? (
        <label>
          <span>Canonical JSON result</span>
          <textarea readOnly value={preview.text} />
        </label>
      ) : (
        <p>
          Binary result: {formatBytes(response.resultByteLength)} verified; no text preview shown.
        </p>
      )}
      {downloadUrl === null ? (
        <p role="status">
          Verified-result download is not supported by this browser.
        </p>
      ) : downloadUrl === undefined ? null : (
        <a href={downloadUrl} download={filename} className="secondary-button">
          Download verified result
        </a>
      )}
    </div>
  );
}

function resultPreview(bytes: Uint8Array): { kind: "json"; text: string } | { kind: "binary" } {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    JSON.parse(text);
    return { kind: "json", text };
  } catch {
    return { kind: "binary" };
  }
}

function verifiedResultFilename(
  response: JobAnalysisResultReadSuccess,
  kind: "json" | "binary"
): string {
  const identity = `${response.analysisResultRef}--${response.resultSchemaId}`
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${identity || "analysis-result"}.${kind === "json" ? "json" : "bin"}`;
}

function formatBytes(value: number): string {
  return `${value.toLocaleString("en-US")} byte${value === 1 ? "" : "s"}`;
}
