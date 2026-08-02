import type { Ref } from "react";

import type { JobCreateUnconfirmedRecoveryView } from "./job-create-panel-model";

export function JobCreateUnconfirmedRecovery({
  view,
  statusRef,
  retryButtonRef,
  onRetry,
  onStopTracking
}: {
  view: JobCreateUnconfirmedRecoveryView;
  statusRef: Ref<HTMLParagraphElement>;
  retryButtonRef: Ref<HTMLButtonElement>;
  onRetry: () => void;
  onStopTracking: () => void;
}) {
  const observationDescribed =
    view.observationStatus !== "" && !view.checking;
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
        {view.statusMessage}
      </p>
      <div className="workflow-actions">
        {view.checking || view.checkPending ? (
          <p role="status">
            Checking whether the Job exists. No submission will be sent.
          </p>
        ) : null}
        {view.canRetrySubmission ? (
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
          {view.observationStatus}
        </p>
      ) : null}
      {view.canRetrySubmission ? (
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
