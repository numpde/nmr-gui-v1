import type { ReactNode } from "react";

import { ArmedDestructiveAction } from "../../ui/ArmedDestructiveAction";
import type {
  JobDeletionPreparing,
  JobDeletionRunning,
  JobDeletionState,
  JobDeletionUnconfirmed
} from "./job-deletion-state";
import type { SelectedJob } from "./selected-job-state";

export type JobDeletionPanelActions = Readonly<{
  onDelete: (candidate: SelectedJob) => void;
  onRetry: (candidate: JobDeletionUnconfirmed) => void;
  onCancelPreparation: (candidate: JobDeletionPreparing) => void;
  onStopWaiting: (candidate: JobDeletionRunning) => void;
  onDiscardRecovery: (candidate: JobDeletionUnconfirmed) => void;
}>;

export type JobDeletionPanelProps = Readonly<{
  state: JobDeletionState;
  selectedJob: SelectedJob | undefined;
  actions: JobDeletionPanelActions;
}>;

export function JobDeletionPanel({
  state,
  selectedJob,
  actions
}: JobDeletionPanelProps) {
  const deletionCandidate = selectedJob?.observation === "current"
    ? selectedJob
    : undefined;

  if (state.status === "idle") {
    return deletionCandidate === undefined ? null : (
      <div className="workflow-actions">
        <DeletionAction candidate={deletionCandidate} onDelete={actions.onDelete} />
      </div>
    );
  }
  if (state.status === "preparing") {
    return (
      <DeletionAttempt>
        <p role="status">Preparing Job deletion.</p>
        <button
          type="button"
          className="secondary-button"
          onClick={() => actions.onCancelPreparation(state)}
        >
          Cancel preparation
        </button>
      </DeletionAttempt>
    );
  }
  if (state.status === "running") {
    return (
      <DeletionAttempt>
        <p role="status">Waiting for the Job deletion response.</p>
        <button
          type="button"
          className="secondary-button"
          onClick={() => actions.onStopWaiting(state)}
        >
          Stop waiting
        </button>
      </DeletionAttempt>
    );
  }
  if (state.status === "unconfirmed") {
    return (
      <DeletionAttempt>
        <p role="alert">{state.message}</p>
        <button
          type="button"
          className="primary-button"
          onClick={() => actions.onRetry(state)}
        >
          Retry same deletion
        </button>
        <button
          type="button"
          className="secondary-button"
          onClick={() => actions.onDiscardRecovery(state)}
        >
          Discard deletion recovery
        </button>
      </DeletionAttempt>
    );
  }
  if (state.status === "committed") {
    return (
      <DeletionAttempt>
        <p role="status">Job deleted.</p>
      </DeletionAttempt>
    );
  }
  return (
    <DeletionAttempt>
      <p role="alert">{state.message}</p>
      {deletionCandidate === undefined ? null : (
        <DeletionAction candidate={deletionCandidate} onDelete={actions.onDelete} />
      )}
    </DeletionAttempt>
  );
}

function DeletionAction({
  candidate,
  onDelete
}: Readonly<{
  candidate: SelectedJob;
  onDelete: (candidate: SelectedJob) => void;
}>) {
  return (
    <ArmedDestructiveAction
      key={candidate.target.selection}
      label="Delete Job"
      confirmationLabel="Delete Job?"
      onConfirm={() => onDelete(candidate)}
    />
  );
}

function DeletionAttempt({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <section className="job-lifecycle-group" aria-label="Job deletion">
      <div className="workflow-actions">{children}</div>
    </section>
  );
}
