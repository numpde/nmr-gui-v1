import { useEffect, useState } from "react";

import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import type { JobReadSuccess } from "../../api/job-read";
import { requirePrincipalRef } from "../../api/principal-ref";
import { principalRefForCredentialRef } from "../../auth/user-signing-import-contract";
import type { ApiRuntimeConfig } from "../../config/runtime-config";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";
import { IdentityColorKeyControl } from "../../ui/IdentityColorKeyControl";
import { OpaqueIdentifier } from "../../ui/OpaqueIdentifier";
import { PreferenceControlDock } from "../../ui/PreferenceControlDock";
import { StatusMark } from "../../ui/StatusDisplay";
import {
  analysisIdentityColor,
  providerIdentityColor
} from "../../ui/identity-color";
import { useIdentityColorKey } from "../../ui/identity-color-preference";
import { JobSummaryFacts } from "../job-details/JobSummaryFacts";
import { ReadOnlyJobInput } from "../job-details/ReadOnlyJobInput";
import { ResultProvenanceFacts } from "../result-details/ResultProvenanceFacts";
import { ResultPresentation } from "../workspace/result-presentation/ResultPresentation";
import { resultPresentationSource } from "../workspace/result-presentation/result-presentation-source";
import {
  prepareResultViewerReads,
  resultViewerLoadFailure,
  type ResultViewerPorts,
  type ViewerResource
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
  const targetKey = resultViewerTargetKey(route, runtimeConfig);
  const [settlement, setSettlement] = useState<ViewerSettlement>(() =>
    pendingViewerSettlement(targetKey, ports)
  );
  const visibleSettlement = viewerSettlementForTarget(
    settlement,
    targetKey,
    ports
  );
  const identityColorScope = {
    apiOrigin: runtimeConfig.nmrApiOrigin,
    principalRef: requirePrincipalRef(
      "Result credential principal reference",
      principalRefForCredentialRef(route.credentialRef)
    )
  };
  const [
    identityColorKey,
    setIdentityColorKey,
    commitIdentityColorKey
  ] = useIdentityColorKey(identityColorScope);

  useEffect(() => {
    const controller = new AbortController();
    const retryJob = visibleSettlement.job?.status !== "success";
    const retryResult = visibleSettlement.result?.status !== "success";
    setSettlement((current) => current.targetKey === targetKey &&
        current.ports === ports
      ? viewerSettlementLoading(current)
      : pendingViewerSettlement(targetKey, ports)
    );
    void runReads();
    return () => controller.abort();

    async function runReads() {
      let preparation;
      try {
        preparation = await prepareResultViewerReads(
          route,
          runtimeConfig,
          ports,
          controller.signal
        );
      } catch {
        preparation = resultViewerLoadFailure();
      }
      if (controller.signal.aborted) return;
      if (preparation.status === "error") {
        publish((current) => ({
          ...current,
          loading: false,
          loadMessage: preparation.message
        }));
        return;
      }
      if (retryJob) {
        const jobSettlement = await preparation.readJob(controller.signal);
        if (jobSettlement === undefined || controller.signal.aborted) return;
        publish((current) => viewerSettlementWithJob(current, jobSettlement));
      }
      if (retryResult) {
        const resultSettlement = await preparation.readResult(controller.signal);
        if (resultSettlement === undefined || controller.signal.aborted) return;
        publish((current) => viewerSettlementWithResult(
          current,
          resultSettlement
        ));
      }
      publish((current) => ({ ...current, loading: false }));
    }

    function publish(
      update: (current: ViewerSettlement) => ViewerSettlement
    ) {
      setSettlement((current) => current.targetKey === targetKey &&
          current.ports === ports
        ? update(current)
        : current
      );
    }
    // Published settlements are command output. Only a new target, port set, or
    // explicit attempt starts another command.
  }, [attempt, ports, targetKey]);

  const retryAvailable = visibleSettlement.loadMessage !== undefined ||
    visibleSettlement.job?.status === "error" ||
    visibleSettlement.result?.status === "error";
  const noResourceSettled = visibleSettlement.job === undefined &&
    visibleSettlement.result === undefined;

  return (
    <>
      <PreferenceControlDock>
        <IdentityColorKeyControl
          value={identityColorKey}
          onChange={setIdentityColorKey}
          onCommit={commitIdentityColorKey}
        />
      </PreferenceControlDock>
      <main
        className="result-viewer"
        aria-labelledby="result-viewer-title"
      >
      <header className="result-viewer__header">
        <h1 id="result-viewer-title">Result</h1>
        <dl>
          <dt>Result</dt>
          <dd><OpaqueIdentifier value={route.analysisResultRef} label="result reference" /></dd>
        </dl>
      </header>
      {noResourceSettled && visibleSettlement.loadMessage !== undefined ? (
        <div className="result-viewer__state" role="alert">
          <p className="message-error">{visibleSettlement.loadMessage}</p>
          <button
            type="button"
            disabled={visibleSettlement.loading}
            aria-busy={visibleSettlement.loading}
            onClick={() => setAttempt((value) => value + 1)}
          >
            Retry
          </button>
        </div>
      ) : noResourceSettled && visibleSettlement.loading ? (
        <div className="result-viewer__state" role="status" aria-label="Loading result">
          <StatusMark kind="progress" className="result-viewer__loading" />
        </div>
      ) : (
        <>
          {visibleSettlement.loadMessage === undefined ? null : (
            <p className="message-error" role="alert">{
              visibleSettlement.loadMessage
            }</p>
          )}
          <JobContext
            resource={visibleSettlement.job}
            identityColorKey={identityColorKey}
          />
          <ResultContent
            resource={visibleSettlement.result}
            identityColorKey={identityColorKey}
          />
          {retryAvailable ? (
            <div className="result-viewer__retry">
              <button
                type="button"
                disabled={visibleSettlement.loading}
                aria-busy={visibleSettlement.loading}
                onClick={() => setAttempt((value) => value + 1)}
              >
                Retry
              </button>
            </div>
          ) : null}
        </>
      )}
      </main>
    </>
  );
}

type ViewerSettlement = Readonly<{
  targetKey: string;
  ports: ResultViewerPorts;
  loading: boolean;
  loadMessage?: string;
  job?: ViewerResource<JobReadSuccess>;
  result?: ViewerResource<JobAnalysisResultReadSuccess>;
}>;

function resultViewerTargetKey(
  route: ResultViewerRoute,
  runtimeConfig: ApiRuntimeConfig
): string {
  return JSON.stringify([
    runtimeConfig.nmrApiOrigin,
    route.credentialRef,
    route.jobRef,
    route.analysisResultRef
  ]);
}

function pendingViewerSettlement(
  targetKey: string,
  ports: ResultViewerPorts
): ViewerSettlement {
  return { targetKey, ports, loading: true };
}

function viewerSettlementLoading(
  settlement: ViewerSettlement
): ViewerSettlement {
  return { ...settlement, loading: true };
}

function viewerSettlementWithJob(
  settlement: ViewerSettlement,
  job: ViewerResource<JobReadSuccess>
): ViewerSettlement {
  const { loadMessage: _settledMessage, ...retained } = settlement;
  return { ...retained, job };
}

function viewerSettlementWithResult(
  settlement: ViewerSettlement,
  result: ViewerResource<JobAnalysisResultReadSuccess>
): ViewerSettlement {
  const { loadMessage: _settledMessage, ...retained } = settlement;
  return { ...retained, result };
}

function viewerSettlementForTarget(
  settlement: ViewerSettlement,
  targetKey: string,
  ports: ResultViewerPorts
): ViewerSettlement {
  return settlement.targetKey === targetKey && settlement.ports === ports
    ? settlement
    : pendingViewerSettlement(targetKey, ports);
}

function JobContext({
  resource,
  identityColorKey
}: Readonly<{
  resource: ViewerResource<JobReadSuccess> | undefined;
  identityColorKey: number;
}>) {
  const jobAnalysisColor = resource?.status === "success"
    ? analysisIdentityColor(
        resource.response.job.analysisKindRef,
        identityColorKey
      )
    : undefined;
  return (
    <>
      <section
        className="result-viewer__card result-viewer__job"
        style={jobAnalysisColor}
        aria-labelledby="result-viewer-job-title"
      >
        <h2 id="result-viewer-job-title">Job details</h2>
        {resource === undefined ? (
          <LoadingResource label="Loading Job details" />
        ) : resource.status === "error" ? (
          <p className="message-error" role="alert">{resource.message}</p>
        ) : (
          <>
            <p className="result-viewer__job-description">
              {resource.response.job.description}
            </p>
            <JobSummaryFacts
              facts={resource.response.job}
              className="result-viewer__facts"
            />
          </>
        )}
      </section>
      {resource?.status === "success" ? (
        <section
          className="result-viewer__card result-viewer__job-input"
          style={jobAnalysisColor}
          aria-label="Analysis input"
        >
          <ReadOnlyJobInput specification={resource.response.specification} />
        </section>
      ) : null}
    </>
  );
}

function ResultContent({
  resource,
  identityColorKey
}: Readonly<{
  resource: ViewerResource<JobAnalysisResultReadSuccess> | undefined;
  identityColorKey: number;
}>) {
  if (resource === undefined) {
    return <LoadingResource label="Loading result" />;
  }
  if (resource.status === "error") {
    return <div className="result-viewer__state" role="alert">
      <p className="message-error">{resource.message}</p>
    </div>;
  }
  return (
    <>
      <section
        className="result-viewer__card result-viewer__result-details"
        style={providerIdentityColor(
          resource.response.providerRef,
          identityColorKey
        )}
        aria-labelledby="result-viewer-details-title"
      >
        <h2 id="result-viewer-details-title">Result details</h2>
        <ResultProvenanceFacts
          facts={resource.response}
          className="result-viewer__facts"
        />
      </section>
      <FeatureErrorBoundary
        label="Result display"
        retryLabel="Retry result rendering"
      >
        <ResultPresentation
          source={resultPresentationSource(resource.response)}
          headingLevel={2}
        />
      </FeatureErrorBoundary>
    </>
  );
}

function LoadingResource({ label }: Readonly<{ label: string }>) {
  return <div className="result-viewer__state" role="status" aria-label={label}>
    <StatusMark kind="progress" className="result-viewer__loading" />
  </div>;
}
