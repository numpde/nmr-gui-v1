export type StateDisplay = Readonly<{
  glyph?: string;
  label: string;
}>;

export const STATE_DISPLAY = {
  open: { glyph: "⏳", label: "Open" },
  closed: { glyph: "⏸", label: "Closed" },
  cancelled: { glyph: "❌", label: "Cancelled" },
  in_progress: { glyph: "⏳", label: "In progress" },
  succeeded: { glyph: "✅", label: "Succeeded" },
  expired: { label: "Expired" },
  failed: { glyph: "❌", label: "Failed" }
} as const satisfies Readonly<Record<string, StateDisplay>>;

export type WorkspaceState = keyof typeof STATE_DISPLAY;

export function stateSentence(state: WorkspaceState): string {
  const display = STATE_DISPLAY[state];
  return "glyph" in display
    ? `${display.glyph} ${display.label}`
    : display.label;
}

export function stateLabel(state: WorkspaceState): string {
  return STATE_DISPLAY[state].label;
}
