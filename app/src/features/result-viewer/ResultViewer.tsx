import { useEffect, useState } from "react";

import type { ApiRuntimeConfig } from "../../config/runtime-config";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { ResultPresentation } from "../workspace/result-presentation/ResultPresentation";
import { resultPresentationSource } from "../workspace/result-presentation/result-presentation-source";
import {
  loadResultViewer,
  resultViewerLoadFailure,
  type ResultViewerLoadResult,
  type ResultViewerPorts
} from "./result-viewer-loader";
import type { ResultViewerRoute } from "./result-viewer-route";
import "./result-viewer.css";

export function ResultViewer({
  route,
  runtimeConfig,
  ports
}: Readonly<{
  route: ResultViewerRoute;
  runtimeConfig: ApiRuntimeConfig;
  ports: ResultViewerPorts;
}>) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<ResultViewerLoadResult>();

  useEffect(() => {
    const controller = new AbortController();
    setResult(undefined);
    void loadResultViewer(route, runtimeConfig, ports, controller.signal).then(
      (settlement) => {
        if (!controller.signal.aborted) setResult(settlement);
      },
      () => {
        if (!controller.signal.aborted) setResult(resultViewerLoadFailure());
      }
    );
    return () => controller.abort();
  }, [attempt, ports, route, runtimeConfig]);

  return (
    <main className="result-viewer" aria-labelledby="result-viewer-title">
      <header className="result-viewer__header">
        <h1 id="result-viewer-title">Result</h1>
        <dl>
          <dt>Job</dt>
          <dd><OpaqueIdentifier value={route.jobRef} label="Job reference" /></dd>
          <dt>Result</dt>
          <dd><OpaqueIdentifier value={route.analysisResultRef} label="result reference" /></dd>
        </dl>
      </header>
      {result === undefined ? (
        <div className="result-viewer__state" role="status" aria-label="Loading result">
          <span className="result-viewer__loading" aria-hidden="true">◌</span>
        </div>
      ) : result.status === "error" ? (
        <div className="result-viewer__state" role="alert">
          <p className="message-error">{result.message}</p>
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>
            Retry
          </button>
        </div>
      ) : (
        <FeatureErrorBoundary
          label="Result display"
          retryLabel="Retry result rendering"
        >
          <ResultPresentation
            source={resultPresentationSource(result.response)}
            headingLevel={2}
          />
        </FeatureErrorBoundary>
      )}
    </main>
  );
}
