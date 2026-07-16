export const DEVELOPER_REQUEST_HISTORY_LIMIT = 20;

export type DeveloperRequestHistoryEntry<Snapshot> = {
  requestRunId: number;
  startedAt: string;
  snapshot: Snapshot;
};

export function retainDeveloperRequest<Snapshot>(
  history: readonly DeveloperRequestHistoryEntry<Snapshot>[],
  requestRunId: number,
  startedAt: string,
  snapshot: Snapshot
): DeveloperRequestHistoryEntry<Snapshot>[] {
  const retainedStart = history.find(
    (entry) => entry.requestRunId === requestRunId
  )?.startedAt ?? startedAt;
  return [
    { requestRunId, startedAt: retainedStart, snapshot },
    ...history.filter((entry) => entry.requestRunId !== requestRunId)
  ]
    .sort((left, right) => right.requestRunId - left.requestRunId)
    .slice(0, DEVELOPER_REQUEST_HISTORY_LIMIT);
}
