import { useState, useSyncExternalStore } from "react";

import {
  createPublishedStateController,
  type PublishedStateController
} from "../ui/published-state-controller";

export const DEVELOPER_REQUEST_HISTORY_LIMIT = 20;

export type DeveloperRequestRun<Owner extends string = string> = Readonly<{
  requestRunId: number;
  owner: Owner;
}>;

export type DeveloperRequestHistoryEntry<Snapshot extends OwnedSnapshot> =
  DeveloperRequestRun & Readonly<{ startedAt: string; snapshot: Snapshot }>;

export type OwnedSnapshot = {
  owner: string;
};

export function retainDeveloperRequest<Snapshot extends OwnedSnapshot>(
  history: readonly DeveloperRequestHistoryEntry<Snapshot>[],
  run: DeveloperRequestRun,
  snapshot: Snapshot,
  now: () => string = currentTimestamp
): readonly DeveloperRequestHistoryEntry<Snapshot>[] {
  if (snapshot.owner !== run.owner) {
    throw new Error(
      `Developer request run ${run.requestRunId} belongs to ${run.owner}, not ${snapshot.owner}.`
    );
  }
  const retainedStart = history.find(
    (entry) => entry.requestRunId === run.requestRunId
  )?.startedAt ?? now();
  return Object.freeze([
    Object.freeze({
      requestRunId: run.requestRunId,
      startedAt: retainedStart,
      owner: run.owner,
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

export type DeveloperRequestLedgerController<
  Snapshot extends OwnedSnapshot
> = Pick<
  PublishedStateController<readonly DeveloperRequestHistoryEntry<Snapshot>[]>,
  "read" | "subscribe"
> & Readonly<{
  begin: <Owner extends Snapshot["owner"]>(
    owner: Owner
  ) => DeveloperRequestRun<Owner>;
  publish: (
    snapshot: Snapshot,
    run: DeveloperRequestRun
  ) => void;
  revise: (
    requestRunId: number,
    owner: Snapshot["owner"],
    revision: (snapshot: Snapshot) => Snapshot
  ) => void;
}>;

export function createDeveloperRequestLedgerController<
  Snapshot extends OwnedSnapshot
>(
  now: () => string = currentTimestamp
): DeveloperRequestLedgerController<Snapshot> {
  const state = createPublishedStateController<
    readonly DeveloperRequestHistoryEntry<Snapshot>[]
  >([]);
  let nextRequestRunId = 0;

  function begin<Owner extends Snapshot["owner"]>(
    owner: Owner
  ): DeveloperRequestRun<Owner> {
    nextRequestRunId += 1;
    return Object.freeze({ requestRunId: nextRequestRunId, owner });
  }

  function publish(snapshot: Snapshot, run: DeveloperRequestRun) {
    state.revise((current) =>
      retainDeveloperRequest(current, run, snapshot, now)
    );
  }

  function revise(
    requestRunId: number,
    owner: Snapshot["owner"],
    revision: (snapshot: Snapshot) => Snapshot
  ) {
    state.revise((current) => {
      const entry = current.find((candidate) =>
        candidate.requestRunId === requestRunId
      );
      if (entry === undefined) return current;
      if (entry.snapshot.owner !== owner) {
        throw new Error(
          `Developer request run ${requestRunId} belongs to ${entry.snapshot.owner}, not ${owner}.`
        );
      }
      const snapshot = revision(entry.snapshot);
      if (snapshot === entry.snapshot) return current;
      if (snapshot.owner !== owner) {
        throw new Error(
          `Developer request run ${requestRunId} belongs to ${owner}, not ${snapshot.owner}.`
        );
      }
      return Object.freeze(current.map((candidate) =>
        candidate.requestRunId === requestRunId
          ? Object.freeze({
              ...candidate,
              snapshot: freezeSnapshot(snapshot)
            })
          : candidate
      ));
    });
  }

  return Object.freeze({ ...state, begin, publish, revise });
}

export function useDeveloperRequestLedger<Snapshot extends OwnedSnapshot>(
  now: () => string = currentTimestamp
) {
  const [controller] = useState(() =>
    createDeveloperRequestLedgerController<Snapshot>(now)
  );
  const history = useSyncExternalStore(
    controller.subscribe,
    controller.read,
    controller.read
  );

  return {
    history,
    begin: controller.begin,
    publish: controller.publish,
    revise: controller.revise
  };
}
