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
  onRetry: () => void;
  onStopTracking: () => void;
}) {
  const checking = observation.status === "running";
  const checkPending =
    observation.status === "idle" && observationDecision.status === "ready";
  const canRetrySubmission =
    (observation.status === "not-visible" || observation.status === "failure") &&
    retryAllowed;
  const observationDescribed = observationStatus !== "" && !checking;
  return (
    <section
      className="unconfirmed-recovery"
      aria-label="Unconfirmed submission recovery"
    >
      <p
        className="message-warning"
        role="status"
        ref={statusRef}
        tabIndex={-1}
      >
        {statusMessage}
      </p>
      <div className="workflow-actions">
        {checking || checkPending ? (
          <p role="status">
            Checking whether the Job exists. No submission will be sent.
          </p>
        ) : null}
        {canRetrySubmission ? (
          <button
            type="button"
            className="secondary-button"
            ref={retryButtonRef}
            onClick={onRetry}
          >
            Retry same submission
          </button>
        ) : null}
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
      {canRetrySubmission ? (
        <p className="message-hint">
          This reuses the same Job and operation identifiers and the exact
          request, so it cannot create a duplicate Job.
        </p>
      ) : null}
      <details className="message-hint">
        <summary>Pause automatic recovery</summary>
        <p>
          The exact request remains in this tab so you can resume it or start
          a different submission later.
        </p>
        <button
          type="button"
          className="secondary-button"
          onClick={onStopTracking}
        >
          Pause recovery
        </button>
      </details>
    </section>
  );
}
