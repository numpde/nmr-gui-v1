import type { ReactNode } from "react";

import { JobDeletionAction } from "./JobDeletionAction";
import {
  jobDeletionView,
  type JobDeletionBinding
} from "./job-deletion-view";

export function JobDeletionPanel({
  state,
  candidate,
  actions,
  blocked = false
}: JobDeletionBinding) {
  const model = jobDeletionView(state, candidate);
  if (model.kind === "hidden") return null;
  if (model.kind === "delete") {
    return (
      <div className="workflow-actions">
        <JobDeletionAction blocked={blocked} candidate={model.candidate} onDelete={actions.onDelete} />
      </div>
    );
  }
  if (model.kind === "preparing") {
    return (
      <DeletionAttempt>
        <p role="status">{model.message}</p>
        <button
          type="button"
          className="secondary-button"
          onClick={() => actions.onCancelPreparation(model.attempt)}
        >
          {model.actionLabel}
        </button>
      </DeletionAttempt>
    );
  }
  if (model.kind === "running") {
    return (
      <DeletionAttempt>
        <p role="status">{model.message}</p>
        <button
          type="button"
          className="secondary-button"
          onClick={() => actions.onStopWaiting(model.attempt)}
        >
          {model.actionLabel}
        </button>
      </DeletionAttempt>
    );
  }
  if (model.kind === "unconfirmed") {
    return (
      <DeletionAttempt>
        <p role="alert">{model.attempt.message}</p>
        <button
          type="button"
          className="primary-button"
          disabled={blocked}
          onClick={() => actions.onRetry(model.attempt)}
        >
          {model.retryLabel}
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={() => actions.onDiscardRecovery(model.attempt)}
        >
          {model.discardLabel}
        </button>
      </DeletionAttempt>
    );
  }
  if (model.kind === "committed") {
    return (
      <DeletionAttempt>
        <p role="status">{model.message}</p>
      </DeletionAttempt>
    );
  }
  return (
    <DeletionAttempt>
      <p role="alert">{model.message}</p>
      {model.candidate === undefined ? null : (
        <JobDeletionAction blocked={blocked} candidate={model.candidate} onDelete={actions.onDelete} />
      )}
    </DeletionAttempt>
  );
}

function DeletionAttempt({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <section className="job-lifecycle-group" aria-label="Job deletion">
      <div className="workflow-actions">{children}</div>
    </section>
  );
}
