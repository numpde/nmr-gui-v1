import { useRef, useState } from "react";

export const DEVELOPER_REQUEST_HISTORY_LIMIT = 20;

export type DeveloperRequestHistoryEntry<Snapshot> = {
  requestRunId: number;
  startedAt: string;
  snapshot: Snapshot;
};

type OwnedSnapshot = {
  owner: string;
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

function currentTimestamp(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function useDeveloperRequestLedger<Snapshot extends OwnedSnapshot>(
  now: () => string = currentTimestamp
) {
  const nextRequestRunId = useRef(0);
  const historyRef = useRef<DeveloperRequestHistoryEntry<Snapshot>[]>([]);
  const focusedRequestRunIdRef = useRef<number | null>(null);
  const [history, setHistory] = useState(historyRef.current);
  const [focusedRequestRunId, setFocusedRequestRunId] = useState<number | null>(
    null
  );

  function publishHistory(
    revision: (
      current: readonly DeveloperRequestHistoryEntry<Snapshot>[]
    ) => DeveloperRequestHistoryEntry<Snapshot>[]
  ) {
    const next = revision(historyRef.current);
    historyRef.current = next;
    setHistory(next);
  }

  function focus(requestRunId: number | null) {
    focusedRequestRunIdRef.current = requestRunId;
    setFocusedRequestRunId(requestRunId);
  }

  function readFocusedRequest() {
    const requestRunId = focusedRequestRunIdRef.current;
    return requestRunId === null
      ? undefined
      : historyRef.current.find((entry) => entry.requestRunId === requestRunId);
  }

  function begin(): number {
    nextRequestRunId.current += 1;
    focus(nextRequestRunId.current);
    return nextRequestRunId.current;
  }

  function publish(snapshot: Snapshot, requestRunId: number) {
    publishHistory((current) =>
      retainDeveloperRequest(current, requestRunId, now(), snapshot)
    );
    if (nextRequestRunId.current === requestRunId) focus(requestRunId);
  }

  function publishOrClear(snapshot: Snapshot | null, requestRunId: number) {
    if (snapshot === null) {
      if (focusedRequestRunIdRef.current === requestRunId) focus(null);
    } else {
      publish(snapshot, requestRunId);
    }
  }

  function revise(
    requestRunId: number,
    owner: Snapshot["owner"],
    revision: (snapshot: Snapshot) => Snapshot
  ) {
    publishHistory((current) => current.map((entry) =>
      entry.requestRunId === requestRunId && entry.snapshot.owner === owner
        ? { ...entry, snapshot: revision(entry.snapshot) }
        : entry
    ));
  }

  function settleWhenAborted(
    snapshot: Snapshot,
    requestRunId: number,
    signal: AbortSignal,
    revision: (snapshot: Snapshot) => Snapshot
  ) {
    const settle = () => revise(
      requestRunId,
      snapshot.owner,
      revision
    );
    if (signal.aborted) {
      settle();
    } else {
      signal.addEventListener("abort", settle, { once: true });
    }
  }

  function clearFocusWhen(predicate: (snapshot: Snapshot) => boolean) {
    const focused = readFocusedRequest();
    if (focused === undefined || predicate(focused.snapshot)) focus(null);
  }

  const focusedRequest = focusedRequestRunId === null
    ? undefined
    : history.find((entry) => entry.requestRunId === focusedRequestRunId);

  return {
    history,
    focusedRequest,
    begin,
    publish,
    publishOrClear,
    revise,
    settleWhenAborted,
    readFocusedRequest,
    clearFocus: () => focus(null),
    clearFocusWhen
  };
}
