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
      { requestRunId: 1, startedAt: "2026-07-16T16:00:00Z", owner: "read" },
      { owner: "read", status: "awaiting outcome" }
    );
    const settled = retainDeveloperRequest(
      started,
      { requestRunId: 1, startedAt: "2026-07-16T16:00:30Z", owner: "read" },
      { owner: "read", status: "response 204" }
    );

    expect(settled).toEqual([
      {
        requestRunId: 1,
        startedAt: "2026-07-16T16:00:00Z",
        phase: "detailed",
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
      { requestRunId: 2, startedAt, owner: "second" },
      { owner: "second" }
    );
    history = retainDeveloperRequest(
      history,
      { requestRunId: 1, startedAt, owner: "first" },
      { owner: "first" }
    );
    for (
      let requestRunId = 3;
      requestRunId <= DEVELOPER_REQUEST_HISTORY_LIMIT + 2;
      requestRunId += 1
    ) {
      history = retainDeveloperRequest(
        history,
        { requestRunId, startedAt, owner: `request ${requestRunId}` },
        { owner: `request ${requestRunId}` }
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

    expect(result.current.focusedRequest?.phase).toBe("detailed");
    expect(result.current.focusedRequest?.phase === "detailed" &&
      result.current.focusedRequest.snapshot.owner).toBe("second");
    expect(result.current.history.find(
      (entry) => entry.phase === "detailed" && entry.snapshot.owner === "first"
    )).toMatchObject({ snapshot: { status: "settled" } });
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
      const run = result.current.begin("read");
      result.current.publish({ owner: "read" }, run);
    });

    expect(result.current.history[0]?.startedAt).toBe(
      "2026-07-16T16:00:00Z"
    );
    expect(timestamps).toEqual(["2026-07-16T16:00:30Z"]);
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

  it("retains and focuses a run before request details are available", () => {
    type Snapshot = { owner: string; status: string };
    const { result } = renderHook(() =>
      useDeveloperRequestLedger<Snapshot>(() => "2026-07-16T16:00:00Z")
    );

    act(() => {
      result.current.begin("signing");
    });

    expect(result.current.focusedRequest).toMatchObject({
      phase: "pending",
      owner: "signing"
    });
    expect(result.current.history).toHaveLength(1);
  });

  it("restores the prior request when a newer run ends before details exist", () => {
    type Snapshot = { owner: string; status: string };
    const { result } = renderHook(() =>
      useDeveloperRequestLedger<Snapshot>(() => "2026-07-16T16:00:00Z")
    );
    let first!: ReturnType<typeof result.current.begin>;
    let second!: ReturnType<typeof result.current.begin>;

    act(() => {
      first = result.current.begin("first");
      second = result.current.begin("second");
      result.current.publishOrClear(null, second);
      result.current.publish({ owner: "first", status: "settled" }, first);
    });

    expect(result.current.history).toHaveLength(1);
    expect(result.current.history.find(
      (entry) => entry.requestRunId === first.requestRunId
    )).toMatchObject({ snapshot: { status: "settled" } });
    expect(result.current.focusedRequest?.requestRunId).toBe(
      first.requestRunId
    );
  });

  it("discards only an unpublished run", () => {
    type Snapshot = { owner: string; status: string };
    const { result } = renderHook(() =>
      useDeveloperRequestLedger<Snapshot>(() => "2026-07-16T16:00:00Z")
    );
    let first!: ReturnType<typeof result.current.begin>;
    let pending!: ReturnType<typeof result.current.begin>;

    act(() => {
      first = result.current.begin("first");
      result.current.publish({ owner: "first", status: "sent" }, first);
      pending = result.current.begin("second");
      result.current.discardPending(pending);
      result.current.discardPending(first);
    });

    expect(result.current.history).toEqual([
      expect.objectContaining({
        requestRunId: first.requestRunId,
        phase: "detailed",
        snapshot: { owner: "first", status: "sent" }
      })
    ]);
    expect(result.current.focusedRequest).toBeUndefined();
  });
});
