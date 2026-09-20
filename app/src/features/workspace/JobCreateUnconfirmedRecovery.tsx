import type { Ref } from "react";

import { SymbolButton } from "../../ui/SymbolButton";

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
        ref={statusRef}
        tabIndex={-1}
      >
        {view.retryBlockedMessage ?? "Retry the same submission to recover its result."}
      </p>
      {view.canRetrySubmission ? (
        <div className="workflow-actions">
          <SymbolButton
            label="Retry same submission"
            symbol="↻"
            busy={false}
            disabled={false}
            ref={retryButtonRef}
            onClick={onRetry}
          />
          <p className="message-hint">
            This reuses the same operation reference and exact request, so an
            earlier committed Job is replayed rather than duplicated.
          </p>
        </div>
      ) : null}
    </section>
  );
}
