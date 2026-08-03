import {
  DEVELOPER_REQUEST_HISTORY_LIMIT,
  type DeveloperRequestHistoryEntry
} from "../../diagnostics/developer-request-ledger";
import {
  developerSnapshotHeading,
  developerSnapshotText,
  type DeveloperSnapshot
} from "./developer-request-evidence";

export type DeveloperDetailsEntryView = Readonly<{
  requestRunId: number;
  startedAt: string;
  heading: string;
  text: string;
}>;

export type DeveloperDetailsPanelModel = Readonly<{
  retentionLimit: number;
  retainedCount: number;
  latest: Readonly<{
    startedAt: string | null;
    text: string;
  }>;
  earlier: readonly DeveloperDetailsEntryView[];
  historyEmptyMessage:
    | "No signed request attempts are retained."
    | "The latest request above is the only retained request."
    | null;
}>;

function freeze<T extends object>(value: T): Readonly<T> {
  return Object.freeze(value);
}

export function developerDetailsPanelModel(input: Readonly<{
  history: readonly DeveloperRequestHistoryEntry<DeveloperSnapshot>[];
}>): DeveloperDetailsPanelModel {
  const latest = input.history[0];
  const earlier = freeze(input.history.slice(1).map((entry) => freeze({
    requestRunId: entry.requestRunId,
    startedAt: entry.startedAt,
    heading: developerSnapshotHeading(entry.snapshot),
    text: developerSnapshotText(entry.snapshot)
  })));
  return freeze({
    retentionLimit: DEVELOPER_REQUEST_HISTORY_LIMIT,
    retainedCount: input.history.length,
    latest: freeze({
      startedAt: latest?.startedAt ?? null,
      text: developerSnapshotText(latest?.snapshot ?? null)
    }),
    earlier,
    historyEmptyMessage: input.history.length === 0
      ? "No signed request attempts are retained."
      : input.history.length === 1
        ? "The latest request above is the only retained request."
        : null
  });
}
