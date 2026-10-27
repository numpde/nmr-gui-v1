import type { Ref } from "react";

import { SymbolButton } from "../../ui/SymbolButton";

import type { JobCreateUnconfirmedRecoveryView } from "./job-create-panel-model";
import { JOB_CREATE_LABELS } from "./job-create-presentation";

/**
 * @displayWhen An unconfirmed Job submission has an admissible retry.
 * @evidence Retry preserves the original body and operation reference with a fresh signature; only a successful response establishes creation or recovery of the original creation receipt.
 */
const JOB_CREATE_RETRY_MESSAGE = "Retrying uses the original submission details and identifier. A successful retry creates the Job or returns its original creation confirmation, without creating a duplicate.";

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
        ref={statusRef}
        tabIndex={-1}
      >
        {view.retryBlockedMessage ?? "Retry the same submission to recover its result."}
      </p>
      {view.canRetrySubmission ? (
        <div className="workflow-actions">
          <SymbolButton
            label={JOB_CREATE_LABELS.retry}
            symbol="↻"
            busy={false}
            disabled={false}
            ref={retryButtonRef}
            onClick={onRetry}
          />
          <p className="message-hint">
            {JOB_CREATE_RETRY_MESSAGE}
          </p>
        </div>
      ) : null}
    </section>
  );
}
