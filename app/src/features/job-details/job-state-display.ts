import type { JobState } from "../../api/job-state";
import type { StatusMarkKind } from "../../ui/StatusDisplay";

const JOB_STATE_DISPLAY = {
  open: { mark: "play", label: "Open" },
  closed: { mark: "pause", label: "Paused" },
  cancelled: { mark: "failure", label: "Cancelled" }
} as const satisfies Readonly<Record<JobState, {
  mark: StatusMarkKind;
  label: string;
}>>;

export function jobStateDisplay(state: JobState) {
  return JOB_STATE_DISPLAY[state];
}
