import type {
  JobDeletionPreparing,
  JobDeletionRunning,
  JobDeletionState,
  JobDeletionUnconfirmed
} from "./job-deletion-state";
import type { SelectedJob } from "./selected-job-state";

export type JobDeletionActions = Readonly<{
  onDelete: (candidate: SelectedJob) => void;
  onRetry: (candidate: JobDeletionUnconfirmed) => void;
  onCancelPreparation: (candidate: JobDeletionPreparing) => void;
  onStopWaiting: (candidate: JobDeletionRunning) => void;
  onDiscardRecovery: (candidate: JobDeletionUnconfirmed) => void;
}>;

export type JobDeletionBinding = Readonly<{
  blocked?: boolean;
  state: JobDeletionState;
  candidate: SelectedJob | undefined;
  actions: JobDeletionActions;
}>;

export type JobDeletionView =
  | Readonly<{ kind: "hidden" }>
  | Readonly<{ kind: "delete"; candidate: SelectedJob }>
  | Readonly<{
      kind: "preparing";
      attempt: JobDeletionPreparing;
      message: string;
      actionLabel: string;
    }>
  | Readonly<{
      kind: "running";
      attempt: JobDeletionRunning;
      message: string;
      actionLabel: string;
    }>
  | Readonly<{
      kind: "unconfirmed";
      attempt: JobDeletionUnconfirmed;
      message: string;
      retryLabel: string;
      discardLabel: string;
    }>
  | Readonly<{ kind: "committed"; message: string }>
  | Readonly<{
      kind: "failed";
      message: string;
      candidate: SelectedJob | undefined;
    }>;

/** Projects deletion state once for both workspace presentations. */
export function jobDeletionView(
  state: JobDeletionState,
  candidate: SelectedJob | undefined
): JobDeletionView {
  switch (state.status) {
    case "idle":
      return candidate === undefined
        ? { kind: "hidden" }
        : { kind: "delete", candidate };
    case "preparing":
      return {
        kind: "preparing",
        attempt: state,
        message: "Preparing Job deletion.",
        actionLabel: "Cancel preparation"
      };
    case "running":
      return {
        kind: "running",
        attempt: state,
        message: "Waiting for the Job deletion response.",
        actionLabel: "Stop waiting"
      };
    case "unconfirmed":
      return {
        kind: "unconfirmed",
        attempt: state,
        message: `${state.message} Retrying targets this same Job; a refused retry leaves the earlier outcome unknown. Dismissing recovery only clears this tab's recovery record and does not undo deletion.`,
        retryLabel: "Retry same deletion",
        discardLabel: "Dismiss deletion recovery"
      };
    case "committed":
      return { kind: "committed", message: "Job deleted." };
    case "invalid":
    case "rejected":
      return { kind: "failed", message: state.message, candidate };
  }
}
