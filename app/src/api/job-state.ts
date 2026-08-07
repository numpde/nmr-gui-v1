export const CANCELLED_JOB_STATE = "cancelled" as const;

export type JobState = "open" | "closed" | typeof CANCELLED_JOB_STATE;

export type JobStateObservation = "current" | "stale";

export function isJobState(value: unknown): value is JobState {
  return value === "open" || value === "closed" || value === CANCELLED_JOB_STATE;
}

export function jobStateIsCancelled(state: JobState): boolean {
  return state === CANCELLED_JOB_STATE;
}

export function jobStateCanBeCancelled(state: JobState): boolean {
  return !jobStateIsCancelled(state);
}

/** Preserve terminal cancellation against older non-cancelled observations. */
export function classifyJobStateObservation(
  known: JobState,
  observed: JobState
): JobStateObservation {
  return jobStateIsCancelled(known) && !jobStateIsCancelled(observed)
    ? "stale"
    : "current";
}
