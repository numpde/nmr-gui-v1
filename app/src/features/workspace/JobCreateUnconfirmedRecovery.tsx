import type { Ref } from "react";

import type {
  JobCreateObservationDecision,
  JobCreateObservationState
} from "./job-create-observation";

export function JobCreateUnconfirmedRecovery({
  statusMessage,
  statusRef,
  observation,
  observationDecision,
  observationStatus,
  retryAllowed,
  retryButtonRef,
  onCheck,
  onRetry,
  onStopTracking
}: {
  statusMessage: string;
  statusRef: Ref<HTMLParagraphElement>;
  observation: JobCreateObservationState;
  observationDecision: JobCreateObservationDecision;
  observationStatus: string;
  retryAllowed: boolean;
  retryButtonRef: Ref<HTMLButtonElement>;
  onCheck: () => void;
  onRetry: () => void;
  onStopTracking: () => void;
}) {
  const checking = observation.status === "running";
  const observationDescribed = observationStatus !== "";
  return (
    <section
      className="unconfirmed-recovery"
      aria-label="Unconfirmed submission recovery"
    >
      <p
        className="message-warning"
        role="status"
        ref={retryAllowed ? undefined : statusRef}
        tabIndex={retryAllowed ? undefined : -1}
      >
        {statusMessage}
      </p>
      <div className="workflow-actions">
        <button
          type="button"
          className="primary-button"
          onClick={onCheck}
          aria-describedby={
            observationDescribed ? "job-create-observation-status" : undefined
          }
          disabled={checking || observationDecision.status !== "ready"}
          aria-busy={checking}
        >
          {checking ? "Checking Job reference" : "Check Job reference"}
        </button>
        <button
          type="button"
          className="secondary-button"
          ref={retryAllowed ? retryButtonRef : undefined}
          onClick={onRetry}
          disabled={!retryAllowed}
        >
          Retry same submission
        </button>
      </div>
      {observationDescribed ? (
        <p
          id="job-create-observation-status"
          className="message-hint"
          role="status"
        >
          {observationStatus}
        </p>
      ) : null}
      <p className="message-warning">
        The Job may already exist. Check its reference before retrying or
        abandoning recovery.
      </p>
      <details className="message-hint">
        <summary>Stop recovery</summary>
        <p>
          Stopping recovery discards the exact retry controls for this
          submission.
        </p>
        <button
          type="button"
          className="secondary-button"
          onClick={onStopTracking}
        >
          Stop tracking submission
        </button>
      </details>
    </section>
  );
}
