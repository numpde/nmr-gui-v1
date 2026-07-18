// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  DEVELOPER_REQUEST_HISTORY_LIMIT,
  retainDeveloperRequest,
  useDeveloperRequestLedger
} from "../../../src/diagnostics/developer-request-ledger";

describe("developer request ledger", () => {
  it("updates one request in place without mistaking lifecycle updates for requests", () => {
    const started = retainDeveloperRequest(
      [],
      { requestRunId: 1, startedAt: "2026-07-16T16:00:00Z" },
      "awaiting outcome"
    );
    const settled = retainDeveloperRequest(
      started,
      { requestRunId: 1, startedAt: "2026-07-16T16:00:30Z" },
      "response 204"
    );

    expect(settled).toEqual([
      {
        requestRunId: 1,
        startedAt: "2026-07-16T16:00:00Z",
        snapshot: "response 204"
      }
    ]);
    expect(Object.isFrozen(settled)).toBe(true);
    expect(Object.isFrozen(settled[0])).toBe(true);
  });

  it("keeps the bounded set of most recently started requests in newest-first order", () => {
    const startedAt = "2026-07-16T16:00:00Z";
    let history = retainDeveloperRequest(
      [],
      { requestRunId: 2, startedAt },
      "second"
    );
    history = retainDeveloperRequest(
      history,
      { requestRunId: 1, startedAt },
      "first completed late"
    );
    for (
      let requestRunId = 3;
      requestRunId <= DEVELOPER_REQUEST_HISTORY_LIMIT + 2;
      requestRunId += 1
    ) {
      history = retainDeveloperRequest(
        history,
        { requestRunId, startedAt },
        `request ${requestRunId}`
      );
    }

    expect(history).toHaveLength(DEVELOPER_REQUEST_HISTORY_LIMIT);
    expect(history[0]).toMatchObject({
      requestRunId: DEVELOPER_REQUEST_HISTORY_LIMIT + 2
    });
    expect(history.at(-1)).toMatchObject({ requestRunId: 3 });
  });

  it("keeps focus on the latest run while an older run settles", () => {
    type Snapshot = { owner: string; status: string };
    const { result } = renderHook(() =>
      useDeveloperRequestLedger<Snapshot>(() => "2026-07-16T16:00:00Z")
    );

    act(() => {
      const first = result.current.begin();
      result.current.publish({ owner: "first", status: "pending" }, first);
      const second = result.current.begin();
      result.current.publish({ owner: "second", status: "pending" }, second);
      result.current.publish({ owner: "first", status: "settled" }, first);
    });

    expect(result.current.focusedRequest?.snapshot.owner).toBe("second");
    expect(result.current.history.find(
      (entry) => entry.snapshot.owner === "first"
    )?.snapshot.status).toBe("settled");
  });

  it("settles the exact recorded run when its request is aborted", () => {
    type Snapshot = { owner: string; status: "pending" | "stopped" };
    const controller = new AbortController();
    const { result } = renderHook(() =>
      useDeveloperRequestLedger<Snapshot>(() => "2026-07-16T16:00:00Z")
    );

    act(() => {
      const run = result.current.begin();
      expect(Object.isFrozen(run)).toBe(true);
      const snapshot: Snapshot = { owner: "read", status: "pending" };
      result.current.publish(snapshot, run);
      result.current.settleWhenAborted(
        snapshot,
        run.requestRunId,
        controller.signal,
        (current) => ({ ...current, status: "stopped" })
      );
      controller.abort();
    });

    expect(result.current.history[0]?.snapshot.status).toBe("stopped");
  });

  it("timestamps a request when its run begins, not when details arrive", () => {
    const timestamps = [
      "2026-07-16T16:00:00Z",
      "2026-07-16T16:00:30Z"
    ];
    const { result } = renderHook(() =>
      useDeveloperRequestLedger<{ owner: string }>(() => timestamps.shift()!)
    );

    act(() => {
      const run = result.current.begin();
      result.current.publish({ owner: "read" }, run);
    });

    expect(result.current.history[0]?.startedAt).toBe(
      "2026-07-16T16:00:00Z"
    );
    expect(timestamps).toEqual(["2026-07-16T16:00:30Z"]);
  });
});
