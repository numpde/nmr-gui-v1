import { describe, expect, it, vi } from "vitest";

import {
  carryRefreshRecency,
  settleRefreshRecency
} from "../../../src/features/workspace/refresh-recency";

const EARLIER = "2026-08-08T08:00:00Z";
const LATER = "2026-08-08T09:00:00Z";

describe("refresh recency", () => {
  it("records only an accepted full refresh", () => {
    const now = vi.fn(() => LATER);
    const settled = settleRefreshRecency(
      Object.freeze({ status: "success" as const }),
      Object.freeze({}),
      true,
      now
    );

    expect(settled.lastRefreshedAt).toBe(LATER);
    expect(now).toHaveBeenCalledOnce();
    expect(Object.isFrozen(settled)).toBe(true);
  });

  it("preserves recency through pagination and unsuccessful settlement", () => {
    const now = vi.fn(() => LATER);
    const continuation = settleRefreshRecency(
      Object.freeze({ status: "success" as const }),
      Object.freeze({ lastRefreshedAt: EARLIER }),
      false,
      now
    );
    const failure = settleRefreshRecency(
      Object.freeze({ status: "error" as const }),
      Object.freeze({ lastRefreshedAt: EARLIER }),
      false,
      now
    );

    expect(continuation.lastRefreshedAt).toBe(EARLIER);
    expect(failure.lastRefreshedAt).toBe(EARLIER);
    expect(now).not.toHaveBeenCalled();
  });

  it("carries an earlier successful refresh into running state", () => {
    const running = carryRefreshRecency(
      Object.freeze({ status: "running" as const }),
      Object.freeze({ lastRefreshedAt: EARLIER }),
      true
    );

    expect(running.lastRefreshedAt).toBe(EARLIER);
    expect(Object.isFrozen(running)).toBe(true);
    expect(carryRefreshRecency(running, Object.freeze({}), true)).toBe(running);
  });

  it("does not carry recency into another request scope", () => {
    const running = Object.freeze({ status: "running" as const });

    expect(carryRefreshRecency(
      running,
      Object.freeze({ lastRefreshedAt: EARLIER }),
      false
    )).toBe(running);
  });

  it("rejects a clock value that RelativeTime cannot display", () => {
    expect(() => settleRefreshRecency(
      Object.freeze({ status: "success" as const }),
      Object.freeze({}),
      true,
      () => "not-a-date"
    )).toThrow("Refresh clock must return a PublicDateTime value.");
  });
});
