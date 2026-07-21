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
      { requestRunId: 1, owner: "read" },
      { owner: "read", status: "awaiting outcome" },
      () => "2026-07-16T16:00:00Z"
    );
    const settled = retainDeveloperRequest(
      started,
      { requestRunId: 1, owner: "read" },
      { owner: "read", status: "response 204" },
      () => "2026-07-16T16:00:30Z"
    );

    expect(settled).toEqual([
      {
        requestRunId: 1,
        startedAt: "2026-07-16T16:00:00Z",
        owner: "read",
        snapshot: { owner: "read", status: "response 204" }
      }
    ]);
    expect(Object.isFrozen(settled)).toBe(true);
    expect(Object.isFrozen(settled[0])).toBe(true);
  });

  it("keeps the bounded set of most recently started requests in newest-first order", () => {
    const startedAt = "2026-07-16T16:00:00Z";
    let history = retainDeveloperRequest(
      [],
      { requestRunId: 2, owner: "second" },
      { owner: "second" },
      () => startedAt
    );
    history = retainDeveloperRequest(
      history,
      { requestRunId: 1, owner: "first" },
      { owner: "first" },
      () => startedAt
    );
    for (
      let requestRunId = 3;
      requestRunId <= DEVELOPER_REQUEST_HISTORY_LIMIT + 2;
      requestRunId += 1
    ) {
      history = retainDeveloperRequest(
        history,
        { requestRunId, owner: `request ${requestRunId}` },
        { owner: `request ${requestRunId}` },
        () => startedAt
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
      const first = result.current.begin("first");
      result.current.publish({ owner: "first", status: "pending" }, first);
      const second = result.current.begin("second");
      result.current.publish({ owner: "second", status: "pending" }, second);
      result.current.publish({ owner: "first", status: "settled" }, first);
    });

    expect(result.current.focusedRequest?.snapshot.owner).toBe("second");
    expect(result.current.history.find(
      (entry) => entry.snapshot.owner === "first"
    )).toMatchObject({ snapshot: { status: "settled" } });
  });

  it("focuses the latest published evidence, not the latest allocation", () => {
    const { result } = renderHook(() =>
      useDeveloperRequestLedger<{ owner: string }>(() => "2026-07-16T16:00:00Z")
    );
    let first!: ReturnType<typeof result.current.begin>;
    let second!: ReturnType<typeof result.current.begin>;

    act(() => {
      first = result.current.begin("first");
      result.current.publish({ owner: "first" }, first);
    });
    expect(result.current.focusedRequest?.snapshot.owner).toBe("first");

    act(() => {
      second = result.current.begin("second");
      result.current.begin("third");
      result.current.publish({ owner: "second" }, second);
    });
    expect(result.current.focusedRequest?.snapshot.owner).toBe("second");
  });

  it("timestamps a request when its signed handoff is published", () => {
    const timestamps = [
      "2026-07-16T16:00:00Z",
      "2026-07-16T16:00:30Z"
    ];
    const { result } = renderHook(() =>
      useDeveloperRequestLedger<{ owner: string }>(() => timestamps.shift()!)
    );

    act(() => {
      const run = result.current.begin("read");
      result.current.publish({ owner: "read" }, run);
    });

    expect(result.current.history[0]?.startedAt).toBe(
      "2026-07-16T16:00:00Z"
    );
    expect(timestamps).toEqual(["2026-07-16T16:00:30Z"]);
  });

  it("does not treat an allocated run as request evidence", () => {
    const { result } = renderHook(() =>
      useDeveloperRequestLedger<{ owner: string }>()
    );

    act(() => {
      result.current.begin("signing");
    });

    expect(result.current.history).toEqual([]);
    expect(result.current.focusedRequest).toBeUndefined();
  });

  it("rejects details published for a different request owner", () => {
    const { result } = renderHook(() =>
      useDeveloperRequestLedger<{ owner: string }>()
    );
    const run = result.current.begin("project-list");

    expect(() => act(() => {
      result.current.publish({ owner: "job-list" }, run);
    })).toThrow(
      "Developer request run 1 belongs to project-list, not job-list."
    );
  });

});
