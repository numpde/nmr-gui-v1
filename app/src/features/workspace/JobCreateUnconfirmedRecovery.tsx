import type { Ref } from "react";

import type { JobCreateUnconfirmedRecoveryView } from "./job-create-panel-model";

export function JobCreateUnconfirmedRecovery({
  view,
  statusRef,
  retryButtonRef,
  onRetry
}: {
  view: JobCreateUnconfirmedRecoveryView;
  statusRef: Ref<HTMLParagraphElement>;
  retryButtonRef: Ref<HTMLButtonElement>;
  onRetry: () => void;
}) {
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
        {view.retryBlockedMessage ?? view.outcomeMessage}
      </p>
      {view.canRetrySubmission ? (
        <div className="workflow-actions">
          <button
            type="button"
            className="secondary-button"
            ref={retryButtonRef}
            onClick={onRetry}
          >
            Retry same submission
          </button>
          <p className="message-hint">
            This reuses the same operation reference and exact request, so an
            earlier committed Job is replayed rather than duplicated.
          </p>
        </div>
      ) : null}
    </section>
  );
}
