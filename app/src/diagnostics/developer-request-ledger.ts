import { useRef } from "react";

import { usePublishedState } from "../ui/use-published-state";

export const DEVELOPER_REQUEST_HISTORY_LIMIT = 20;

export type DeveloperRequestRun<Owner extends string = string> = Readonly<{
  requestRunId: number;
  startedAt: string;
  owner: Owner;
}>;

export type DeveloperRequestHistoryEntry<Snapshot extends OwnedSnapshot> =
  DeveloperRequestRun & (
    | Readonly<{ phase: "pending"; owner: Snapshot["owner"] }>
    | Readonly<{ phase: "detailed"; snapshot: Snapshot }>
  );

type OwnedSnapshot = {
  owner: string;
};

export function retainDeveloperRequest<Snapshot extends OwnedSnapshot>(
  history: readonly DeveloperRequestHistoryEntry<Snapshot>[],
  run: DeveloperRequestRun,
  snapshot: Snapshot
): readonly DeveloperRequestHistoryEntry<Snapshot>[] {
  if (snapshot.owner !== run.owner) {
    throw new Error(
      `Developer request run ${run.requestRunId} belongs to ${run.owner}, not ${snapshot.owner}.`
    );
  }
  const retainedStart = history.find(
    (entry) => entry.requestRunId === run.requestRunId
  )?.startedAt ?? run.startedAt;
  return Object.freeze([
    Object.freeze({
      requestRunId: run.requestRunId,
      startedAt: retainedStart,
      owner: run.owner,
      phase: "detailed" as const,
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

  function begin<Owner extends Snapshot["owner"]>(
    owner: Owner
  ): DeveloperRequestRun<Owner> {
    nextRequestRunId.current += 1;
    const requestRunId = nextRequestRunId.current;
    const run = Object.freeze({ requestRunId, startedAt: now(), owner });
    reviseHistory((current) => Object.freeze([
      Object.freeze({ ...run, phase: "pending" as const }),
      ...current
    ].slice(0, DEVELOPER_REQUEST_HISTORY_LIMIT)));
    focus(requestRunId);
    return run;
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
      let nextHistory: readonly DeveloperRequestHistoryEntry<Snapshot>[] = [];
      reviseHistory((current) => {
        nextHistory = Object.freeze(current.filter(
          (entry) => entry.requestRunId !== run.requestRunId
        ));
        return nextHistory;
      });
      if (readFocusedRequestRunId() === run.requestRunId) {
        focus(nextHistory.find(
          (entry) => entry.phase === "pending"
        )?.requestRunId ?? null);
      }
    } else {
      publish(snapshot, run);
    }
  }

  function discardPending(run: DeveloperRequestRun) {
    let discarded = false;
    let nextHistory: readonly DeveloperRequestHistoryEntry<Snapshot>[] = [];
    reviseHistory((current) => {
      const entry = current.find(
        (candidate) => candidate.requestRunId === run.requestRunId
      );
      if (
        entry === undefined ||
        entry.phase !== "pending" ||
        entry.owner !== run.owner
      ) return current;
      discarded = true;
      nextHistory = Object.freeze(current.filter(
        (candidate) => candidate.requestRunId !== run.requestRunId
      ));
      return nextHistory;
    });
    if (discarded && readFocusedRequestRunId() === run.requestRunId) {
      focus(nextHistory.find(
        (entry) => entry.phase === "pending"
      )?.requestRunId ?? null);
    }
  }

  function revise(
    requestRunId: number,
    owner: Snapshot["owner"],
    revision: (snapshot: Snapshot) => Snapshot
  ) {
    reviseHistory((current) => Object.freeze(current.map((entry) =>
      entry.requestRunId === requestRunId &&
        entry.phase === "detailed" &&
        entry.snapshot.owner === owner
        ? Object.freeze({
            ...entry,
            snapshot: freezeSnapshot(revision(entry.snapshot))
          })
        : entry
    )));
  }

  function clearFocusWhen(predicate: (snapshot: Snapshot) => boolean) {
    const focused = readFocusedRequest();
    if (
      focused === undefined ||
      focused.phase === "pending" ||
      predicate(focused.snapshot)
    ) focus(null);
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
    discardPending,
    revise,
    readFocusedRequest,
    clearFocus: () => focus(null),
    clearFocusWhen
  };
}
