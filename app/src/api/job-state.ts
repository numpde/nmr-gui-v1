export const CANCELLED_JOB_STATE = "cancelled" as const;

export type JobAdmissionState = "open" | "closed";
export type JobState = JobAdmissionState | typeof CANCELLED_JOB_STATE;

export type JobStateObservation = "current" | "stale";

export function isJobState(value: unknown): value is JobState {
  return value === "open" || value === "closed" || value === CANCELLED_JOB_STATE;
}

export function isJobAdmissionState(value: unknown): value is JobAdmissionState {
  return value === "open" || value === "closed";
}

export function jobStateIsCancelled(state: JobState): boolean {
  return state === CANCELLED_JOB_STATE;
}

/** Cancellation freezes Upload and provider selections, not descriptive metadata. */
export function jobSelectionIsEditable(state: JobState): boolean {
  return state === "open" || state === "closed";
}

export function jobStateCanBeCancelled(state: JobState): boolean {
  return !jobStateIsCancelled(state);
}

export function nextJobAdmissionState(
  state: JobState
): JobAdmissionState | undefined {
  if (state === "open") return "closed";
  if (state === "closed") return "open";
  return undefined;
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
