import type { JobState } from "../../api/job-state";

const JOB_STATE_DISPLAY = {
  open: { glyph: "▶", label: "Open" },
  closed: { glyph: "⏸", label: "Paused" },
  cancelled: { glyph: "❌", label: "Cancelled" }
} as const satisfies Readonly<Record<JobState, {
  glyph: string;
  label: string;
}>>;

export function jobStateSentence(state: JobState): string {
  const display = JOB_STATE_DISPLAY[state];
  return `${display.glyph} ${display.label}`;
}
