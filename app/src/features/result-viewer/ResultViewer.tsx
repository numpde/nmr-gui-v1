import { useEffect, useState } from "react";

import type { JobAnalysisResultReadSuccess } from "../../api/job-analysis-result-read";
import type { JobReadSuccess } from "../../api/job-read";
import { requirePrincipalRef } from "../../api/principal-ref";
import type { ApiRuntimeConfig } from "../../config/runtime-config";
import { FeatureErrorBoundary } from "../../ui/FeatureErrorBoundary";
import { IdentityColorKeyControl } from "../../ui/IdentityColorKeyControl";
import { useGuiUpdateNotice } from "../../ui/GuiUpdateNotice";
import { NotificationQueue } from "../../ui/NotificationQueue";
import { HelpNotificationContext, ReferenceNotificationContext, useNotificationQueue } from "../../ui/use-notification-queue";
import { PreferenceControlDock } from "../../ui/PreferenceControlDock";
import { StatusMark } from "../../ui/StatusDisplay";
import {
  analysisIdentityColor,
  providerIdentityColor
} from "../../ui/identity-color";
import { useIdentityColorKey } from "../../ui/identity-color-preference";
import { PersistedJobDetails } from "../job-details/PersistedJobDetails";
import { ReadOnlyJobInput } from "../job-details/ReadOnlyJobInput";
import { ResultDetails } from "../result-details/ResultDetails";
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
import { RESOURCE_LABELS } from "../../ui/resource-presentation";
import { ACTION_LABELS } from "../../ui/action-presentation";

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
  const notifications = useNotificationQueue();
  const targetKey = resultViewerTargetKey(route, runtimeConfig);
  const [settlement, setSettlement] = useState<ViewerSettlement>(() =>
    pendingViewerSettlement(targetKey, ports)
  );
  const visibleSettlement = viewerSettlementForTarget(
    settlement,
    targetKey,
    ports
  );
  const identityColorScope = visibleSettlement.principalRef === undefined ? null : {
    apiOrigin: runtimeConfig.nmrApiOrigin,
    principalRef: requirePrincipalRef(
      "Result credential principal reference",
      visibleSettlement.principalRef
    )
  };
  const updateNotice = useGuiUpdateNotice(identityColorScope);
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
      publish((current) => ({ ...current, principalRef: preparation.principalRef }));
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

  const resultRetryAvailable = visibleSettlement.result?.status === "error";
  const retryAvailable = !resultRetryAvailable && (
    visibleSettlement.loadMessage !== undefined ||
    visibleSettlement.job?.status === "error"
  );
  const noResourceSettled = visibleSettlement.job === undefined &&
    visibleSettlement.result === undefined;

  return (
    <ReferenceNotificationContext.Provider value={notifications.showReference}>
    <HelpNotificationContext.Provider value={notifications.showHelp}>
      <NotificationQueue queue={[...notifications.queue, ...updateNotice.queue]}
        dismiss={id => updateNotice.queue.some(item => item.id === id) ? updateNotice.dismiss() : notifications.dismiss(id)}
        restorePageFocus={() => document.querySelector<HTMLElement>("main")?.focus()} />
      <PreferenceControlDock apiOrigin={runtimeConfig.nmrApiOrigin}>
        <IdentityColorKeyControl
          value={identityColorKey}
          onChange={setIdentityColorKey}
          onCommit={commitIdentityColorKey}
        />
      </PreferenceControlDock>
      <main
        className="result-viewer"
        aria-label="Result"
        tabIndex={-1}
      >
      {noResourceSettled && visibleSettlement.loadMessage !== undefined ? (
        <>
          <ResourceState
            kind="error"
            message={visibleSettlement.loadMessage}
            retryBusy={visibleSettlement.loading}
            onRetry={() => setAttempt((value) => value + 1)}
          />
          <a className="secondary-button" href="/">Open workspace</a>
        </>
      ) : noResourceSettled && visibleSettlement.loading ? (
        <ResourceState kind="loading" label="Loading result" />
      ) : (
        <>
          {visibleSettlement.loadMessage === undefined ? null : (
            <p className="message-error" role="alert">{
              visibleSettlement.loadMessage
            }</p>
          )}
          <ResultDetailsView
            analysisResultRef={route.analysisResultRef}
            resource={visibleSettlement.result}
            identityColorKey={identityColorKey}
            retryBusy={visibleSettlement.loading}
            onRetry={() => setAttempt((value) => value + 1)}
          />
          <JobContext
            resource={visibleSettlement.job}
            identityColorKey={identityColorKey}
          />
          <ResultContent resource={visibleSettlement.result} />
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
    </HelpNotificationContext.Provider>
    </ReferenceNotificationContext.Provider>
  );
}

type ViewerSettlement = Readonly<{
  principalRef?: string;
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
  let content;
  if (resource === undefined) {
    content = <ResourceState kind="loading" label="Loading Job details" />;
  } else if (resource.status === "error") {
    content = <ResourceState kind="error" message={resource.message} />;
  } else {
    content = <PersistedJobDetails
      facts={resource.response.job}
      {...(jobAnalysisColor === undefined ? {} : { style: jobAnalysisColor })}
      description={{
        kind: "read-only",
        value: resource.response.job.description
      }}
      analysisInput={(
        <ReadOnlyJobInput specification={resource.response.specification} />
      )}
    />;
  }
  return <section
    className="result-viewer__detail-section"
    aria-labelledby="result-viewer-job-details-title"
  >
    <h2 id="result-viewer-job-details-title">{RESOURCE_LABELS.jobDetails}</h2>
    {content}
  </section>;
}

function ResultDetailsView({
  analysisResultRef,
  resource,
  identityColorKey,
  retryBusy,
  onRetry
}: Readonly<{
  analysisResultRef: ResultViewerRoute["analysisResultRef"];
  resource: ViewerResource<JobAnalysisResultReadSuccess> | undefined;
  identityColorKey: number;
  retryBusy: boolean;
  onRetry: () => void;
}>) {
  const resultColor = resource?.status === "success"
    ? providerIdentityColor(resource.response.providerRef, identityColorKey)
    : undefined;
  return (
    <section
      className="result-viewer__detail-section"
      aria-labelledby="result-viewer-result-details-title"
    >
      <h1 id="result-viewer-result-details-title">Result details</h1>
      <ResultDetails
        mode="detail"
        {...(resultColor === undefined ? {} : { style: resultColor })}
        reference={analysisResultRef}
        {...(resource?.status === "success"
          ? { facts: resource.response }
          : {})}
      >
        {resource === undefined ? (
          <ResourceState kind="loading" label="Loading result details" />
        ) : resource.status === "error" ? (
          <ResourceState
            kind="error"
            message={resource.message}
            retryBusy={retryBusy}
            onRetry={onRetry}
          />
        ) : null}
      </ResultDetails>
    </section>
  );
}

function ResultContent({
  resource
}: Readonly<{
  resource: ViewerResource<JobAnalysisResultReadSuccess> | undefined;
}>) {
  if (resource?.status !== "success") return null;
  return (
    <FeatureErrorBoundary
      label={RESOURCE_LABELS.resultDisplay}
      retryLabel={ACTION_LABELS.retryResultRendering}
    >
      <ResultPresentation
        source={resultPresentationSource(resource.response)}
        headingLevel={2}
      />
    </FeatureErrorBoundary>
  );
}

function ResourceState(props: Readonly<
  | { kind: "loading"; label: string }
  | ({ kind: "error"; message: string } & (
      | { retryBusy?: never; onRetry?: never }
      | { retryBusy: boolean; onRetry: () => void }
    ))
>) {
  if (props.kind === "loading") {
    return <div
      className="result-viewer__state"
      role="status"
      aria-label={props.label}
    >
      <StatusMark kind="progress" className="result-viewer__loading" />
    </div>;
  }
  return <div className="result-viewer__state" role="alert">
    <p className="message-error">{props.message}</p>
    {props.onRetry === undefined ? null : (
      <button
        type="button"
        disabled={props.retryBusy}
        aria-busy={props.retryBusy}
        onClick={props.onRetry}
      >
        Retry
      </button>
    )}
  </div>;
}
