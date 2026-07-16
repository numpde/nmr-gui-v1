export const DEVELOPER_REQUEST_HISTORY_LIMIT = 20;

export type DeveloperRequestHistoryEntry<Snapshot> = {
  requestRunId: number;
  snapshot: Snapshot;
};

export function retainDeveloperRequest<Snapshot>(
  history: readonly DeveloperRequestHistoryEntry<Snapshot>[],
  requestRunId: number,
  snapshot: Snapshot
): DeveloperRequestHistoryEntry<Snapshot>[] {
  return [
    { requestRunId, snapshot },
    ...history.filter((entry) => entry.requestRunId !== requestRunId)
  ]
    .sort((left, right) => right.requestRunId - left.requestRunId)
    .slice(0, DEVELOPER_REQUEST_HISTORY_LIMIT);
}
