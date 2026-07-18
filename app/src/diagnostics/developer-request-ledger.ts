import { useRef } from "react";

import { usePublishedState } from "../ui/use-published-state";

export const DEVELOPER_REQUEST_HISTORY_LIMIT = 20;

export type DeveloperRequestRun = Readonly<{
  requestRunId: number;
  startedAt: string;
}>;

export type DeveloperRequestHistoryEntry<Snapshot> = DeveloperRequestRun & {
  snapshot: Snapshot;
};

type OwnedSnapshot = {
  owner: string;
};

export function retainDeveloperRequest<Snapshot>(
  history: readonly DeveloperRequestHistoryEntry<Snapshot>[],
  run: DeveloperRequestRun,
  snapshot: Snapshot
): readonly DeveloperRequestHistoryEntry<Snapshot>[] {
  const retainedStart = history.find(
    (entry) => entry.requestRunId === run.requestRunId
  )?.startedAt ?? run.startedAt;
  return Object.freeze([
    Object.freeze({
      requestRunId: run.requestRunId,
      startedAt: retainedStart,
      snapshot: freezeSnapshot(snapshot)
    }),
    ...history.filter((entry) => entry.requestRunId !== run.requestRunId)
  ]
    .sort((left, right) => right.requestRunId - left.requestRunId)
    .slice(0, DEVELOPER_REQUEST_HISTORY_LIMIT));
}

function freezeSnapshot<Snapshot>(snapshot: Snapshot): Snapshot {
  return snapshot !== null && typeof snapshot === "object"
    ? Object.freeze(snapshot)
    : snapshot;
}

function currentTimestamp(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function useDeveloperRequestLedger<Snapshot extends OwnedSnapshot>(
  now: () => string = currentTimestamp
) {
  const nextRequestRunId = useRef(0);
  const {
    state: history,
    read: readHistory,
    revise: reviseHistory
  } = usePublishedState<readonly DeveloperRequestHistoryEntry<Snapshot>[]>([]);
  const {
    state: focusedRequestRunId,
    read: readFocusedRequestRunId,
    publish: focus
  } = usePublishedState<number | null>(null);

  function readFocusedRequest() {
    const requestRunId = readFocusedRequestRunId();
    return requestRunId === null
      ? undefined
      : readHistory().find((entry) => entry.requestRunId === requestRunId);
  }

  function begin(): DeveloperRequestRun {
    nextRequestRunId.current += 1;
    const requestRunId = nextRequestRunId.current;
    focus(requestRunId);
    return Object.freeze({ requestRunId, startedAt: now() });
  }

  function publish(snapshot: Snapshot, run: DeveloperRequestRun) {
    reviseHistory((current) =>
      retainDeveloperRequest(current, run, snapshot)
    );
    if (nextRequestRunId.current === run.requestRunId) {
      focus(run.requestRunId);
    }
  }

  function publishOrClear(
    snapshot: Snapshot | null,
    run: DeveloperRequestRun
  ) {
    if (snapshot === null) {
      if (readFocusedRequestRunId() === run.requestRunId) focus(null);
    } else {
      publish(snapshot, run);
    }
  }

  function revise(
    requestRunId: number,
    owner: Snapshot["owner"],
    revision: (snapshot: Snapshot) => Snapshot
  ) {
    reviseHistory((current) => Object.freeze(current.map((entry) =>
      entry.requestRunId === requestRunId && entry.snapshot.owner === owner
        ? Object.freeze({
            ...entry,
            snapshot: freezeSnapshot(revision(entry.snapshot))
          })
        : entry
    )));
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
