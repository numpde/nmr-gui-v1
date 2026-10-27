import type { StatusMarkKind } from "./StatusDisplay";

export type StateDisplay = Readonly<{
  mark?: StatusMarkKind;
  label: string;
}>;

export const STATE_DISPLAY = {
  open: { mark: "play", label: "Open" },
  closed: { mark: "pause", label: "Closed" },
  cancelled: { mark: "failure", label: "Cancelled" },
  in_progress: { mark: "progress", label: "In progress" },
  succeeded: { mark: "success", label: "Succeeded" },
  expired: { label: "Expired" },
  failed: { mark: "failure", label: "Failed" }
} as const satisfies Readonly<Record<string, StateDisplay>>;

export type WorkspaceState = keyof typeof STATE_DISPLAY;

export function stateDisplay(state: WorkspaceState): StateDisplay {
  return STATE_DISPLAY[state];
}

export function stateLabel(state: WorkspaceState): string {
  return STATE_DISPLAY[state].label;
}

export const LOCAL_STATE_LABELS = { draft: "Draft", unknown: "Unknown" } as const;
