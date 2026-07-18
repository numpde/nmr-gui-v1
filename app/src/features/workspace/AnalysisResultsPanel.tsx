import { useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";

import type { AnalysisResultListItem } from "../../api/job-analysis-result-list";
import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import {
  canonicalBase64Bytes,
  parseCanonicalBase64
} from "../../protocol/canonical-base64";
import { useFocusOwnership } from "../focus-ownership";
import { RelativeTime } from "../RelativeTime";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import {
  sameJobRequestScope,
  type JobRequestScope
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

export function AnalysisResultsPanel({
  currentJobScope,
  listState,
  readState,
  disabled,
  onRefresh,
  onLoadMore,
  onOpen
}: {
  currentJobScope: JobRequestScope | undefined;
  listState: AnalysisResultListState;
  readState: AnalysisResultReadState;
  disabled: boolean;
  onRefresh: () => void;
  onLoadMore: (target: AnalysisResultPageTarget) => void;
  onOpen: (target: AnalysisResultReadTarget) => void;
}) {
  const selectedJobRef = currentJobScope?.jobRef ?? null;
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
  function currentResultReadTarget(
    item: AnalysisResultListItem
  ): AnalysisResultReadTarget | undefined {
    return listCurrent
      ? analysisResultReadTarget(listState, item)
      : undefined;
  }
  const publishedRetryTarget = analysisResultReadRetryTarget(listState, readState);
  const retryTarget = listCurrent ? publishedRetryTarget : undefined;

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
          disabled={
            disabled ||
            selectedJobRef === null ||
            visibleListState.status === "running"
          }
          aria-busy={
            visibleListState.status === "running" &&
            visibleListState.loadingCursor === undefined
          }
          onClick={onRefresh}
        >
          {visibleListState.status === "running" &&
          visibleListState.loadingCursor === undefined
            ? "Refreshing results"
            : "Refresh results"}
        </button>
      </div>

      {visibleListState.status === "error" ? (
        <div className="result-error">
          <p role="alert">{visibleListState.message}</p>
          <button
            type="button"
            className="secondary-button"
            disabled={
              disabled ||
              !listCurrent
            }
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
            Retry results
          </button>
        </div>
      ) : null}
      {visibleListState.status === "idle" ? (
        <p role="status">Results have not been checked.</p>
      ) : visibleListState.status === "running" && results.length === 0 ? (
        <p role="status">Checking for accepted results.</p>
      ) : visibleListState.status === "success" && results.length === 0 ? (
        <p role="status">No accepted results yet.</p>
      ) : visibleListState.status === "error" && results.length === 0 ? null : (
        <>
          <p role="status">
            {visibleListState.status === "running" &&
            visibleListState.loadingCursor !== undefined
              ? `Loading more accepted results; ${results.length} shown.`
              : visibleListState.status === "running"
                ? `Refreshing accepted results; ${results.length} previously verified shown.`
              : `${results.length} accepted result${results.length === 1 ? "" : "s"} shown.`}
          </p>
          <ul className="analysis-result-list">
            {results.map((result) => (
              <li key={result.analysisResultRef}>
                <div className="analysis-result-summary">
                  <dl>
                    <div><dt>Created</dt><dd><RelativeTime timestamp={result.createdAt} /></dd></div>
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
                    Open result
                  </button>
                </div>
                <details>
                  <summary>Result identity and fingerprint</summary>
                  <dl>
                    <div>
                      <dt>Result reference</dt>
                      <dd>
                        <OpaqueIdentifier
                          value={result.analysisResultRef}
                          label="result reference"
                        />
                      </dd>
                    </div>
                    <div>
                      <dt>SHA-256</dt>
                      <dd>
                        <OpaqueIdentifier
                          value={result.resultFingerprint}
                          label="result SHA-256"
                        />
                      </dd>
                    </div>
                  </dl>
                </details>
              </li>
            ))}
          </ul>
          {nextCursor !== null ? (
            <button
              type="button"
              className="secondary-button"
              disabled={disabled || !listCurrent}
              aria-disabled={
                disabled ||
                !listCurrent ||
                visibleListState.status === "running"
              }
              aria-busy={visibleListState.status === "running"}
              onClick={() => {
                if (
                  listCurrent &&
                  visibleListState.status !== "running" &&
                  !disabled
                ) {
                  if (currentPageTarget !== undefined) {
                    onLoadMore(currentPageTarget);
                  }
                }
              }}
            >
              {visibleListState.status === "running"
                ? "Loading more results"
                : "Load more results"}
            </button>
          ) : null}
        </>
      )}

      <ResultReadView
        state={visibleReadState}
        statusRef={readStatusRef}
        retryTarget={retryTarget}
        disabled={
          disabled ||
          (visibleReadState.status === "error" && retryTarget === undefined)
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
  retryTarget,
  disabled,
  onRetry
}: {
  state: AnalysisResultReadState;
  statusRef: RefObject<HTMLDivElement>;
  retryTarget: AnalysisResultReadTarget | undefined;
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
          disabled={disabled || retryTarget === undefined}
          onClick={(event) => {
            if (retryTarget !== undefined) onRetry(retryTarget, event.currentTarget);
          }}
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
  const canonicalResultBytes = useMemo(() => {
    const canonical = parseCanonicalBase64(response.canonicalResultBase64);
    if (canonical?.decodedByteLength !== response.resultByteLength) {
      throw new Error("Verified AnalysisResult evidence is internally inconsistent.");
    }
    return canonicalBase64Bytes(canonical);
  }, [response.canonicalResultBase64, response.resultByteLength]);
  const preview = useMemo(
    () => resultPreview(canonicalResultBytes),
    [canonicalResultBytes]
  );
  const [download, setDownload] = useState<{
    source: string;
    kind: "json" | "binary";
    url: string | null;
  }>();
  useEffect(() => {
    if (
      typeof URL.createObjectURL !== "function" ||
      typeof URL.revokeObjectURL !== "function"
    ) {
      setDownload({
        source: response.canonicalResultBase64,
        kind: preview.kind,
        url: null
      });
      return;
    }
    const bytes = canonicalResultBytes;
    let url: string;
    try {
      url = URL.createObjectURL(
        new Blob([bytes.buffer], {
          type: preview.kind === "json" ? "application/json" : "application/octet-stream"
        })
      );
    } catch {
      // Blob URL support is a runtime capability: browsers may expose the API
      // but reject allocation. Keep the verified result visible in that case.
      setDownload({
        source: response.canonicalResultBase64,
        kind: preview.kind,
        url: null
      });
      return;
    }
    setDownload({
      source: response.canonicalResultBase64,
      kind: preview.kind,
      url
    });
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [canonicalResultBytes, response.canonicalResultBase64, preview.kind]);
  const downloadUrl =
    download?.source === response.canonicalResultBase64 &&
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
