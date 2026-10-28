import type {
  JobDeletionPreparing,
  JobDeletionRunning,
  JobDeletionState,
  JobDeletionUnconfirmed
} from "./job-deletion-state";
import type { SelectedJob } from "./selected-job-state";
import { ACTION_LABELS } from "../../ui/action-presentation";

export const JOB_DELETED_MESSAGE = "Job deleted.";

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
        actionLabel: ACTION_LABELS.cancelPreparation
      };
    case "running":
      return {
        kind: "running",
        attempt: state,
        message: "Waiting for the Job deletion response.",
        actionLabel: ACTION_LABELS.stopWaiting
      };
    case "unconfirmed":
      return {
        kind: "unconfirmed",
        attempt: state,
        /**
         * @displayWhen A Job deletion remains unconfirmed and recovery actions are displayed.
         * @evidence A rejected retry leaves the earlier outcome unknown; dismissal clears tab-local tracking without sending a server request.
         */
        message: `${state.message} A rejected retry does not tell us whether the earlier deletion succeeded. “Dismiss deletion recovery” stops tracking this deletion in this tab; it does not undo deletion.`,
        retryLabel: "Retry same deletion",
        discardLabel: "Dismiss deletion recovery"
      };
    case "committed":
      return { kind: "committed", message: JOB_DELETED_MESSAGE };
    case "invalid":
    case "rejected":
      return { kind: "failed", message: state.message, candidate };
  }
}
