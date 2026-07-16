import { describe, expect, it } from "vitest";

import {
  DEVELOPER_REQUEST_HISTORY_LIMIT,
  retainDeveloperRequest
} from "../../../src/diagnostics/developer-request-history";

describe("developer request history", () => {
  it("updates one request in place without mistaking lifecycle updates for requests", () => {
    const started = retainDeveloperRequest(
      [],
      1,
      "2026-07-16T16:00:00Z",
      "awaiting outcome"
    );
    const settled = retainDeveloperRequest(
      started,
      1,
      "2026-07-16T16:00:30Z",
      "response 204"
    );

    expect(settled).toEqual([
      {
        requestRunId: 1,
        startedAt: "2026-07-16T16:00:00Z",
        snapshot: "response 204"
      }
    ]);
  });

  it("keeps the bounded set of most recently started requests in newest-first order", () => {
    const startedAt = "2026-07-16T16:00:00Z";
    let history = retainDeveloperRequest([], 2, startedAt, "second");
    history = retainDeveloperRequest(history, 1, startedAt, "first completed late");
    for (let requestRunId = 3; requestRunId <= DEVELOPER_REQUEST_HISTORY_LIMIT + 2; requestRunId += 1) {
      history = retainDeveloperRequest(
        history,
        requestRunId,
        startedAt,
        `request ${requestRunId}`
      );
    }

    expect(history).toHaveLength(DEVELOPER_REQUEST_HISTORY_LIMIT);
    expect(history[0]).toMatchObject({ requestRunId: DEVELOPER_REQUEST_HISTORY_LIMIT + 2 });
    expect(history.at(-1)).toMatchObject({ requestRunId: 3 });
  });
});
