import { STATE_DISPLAY } from "../../ui/state-display";
import type { JobState } from "../../api/job-state";
import type { StatusMarkKind } from "../../ui/StatusDisplay";

const JOB_STATE_DISPLAY = {
  open: STATE_DISPLAY.open,
  closed: { mark: "pause", label: "Paused" },
  cancelled: STATE_DISPLAY.cancelled
} as const satisfies Readonly<Record<JobState, {
  mark: StatusMarkKind;
  label: string;
}>>;

export function jobStateDisplay(state: JobState) {
  return JOB_STATE_DISPLAY[state];
}
