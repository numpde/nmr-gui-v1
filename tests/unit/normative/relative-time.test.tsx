// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  formatRelativeTime,
  RelativeTime
} from "../../../src/features/RelativeTime";

const NOW = Date.parse("2026-07-16T16:00:00Z");

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("relative time", () => {
  it.each([
    ["2026-07-16T15:59:45Z", "less than a minute ago"],
    ["2026-07-16T15:58:30Z", "2 minutes ago"],
    ["2026-07-16T12:00:00Z", "4 hours ago"],
    ["2026-07-14T16:00:00Z", "2 days ago"],
    ["2026-05-16T16:00:00Z", "2 months ago"],
    ["2027-07-16T16:00:00Z", "in 1 year"]
  ])("renders %s relative to the current clock", (timestamp, expected) => {
    expect(formatRelativeTime(timestamp, NOW)).toBe(expected);
  });

  it("preserves the exact API timestamp as time metadata", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    render(<RelativeTime timestamp="2026-07-16T12:00:00Z" />);

    const time = screen.getByText("4 hours ago");
    expect(time.tagName).toBe("TIME");
    expect(time.getAttribute("datetime")).toBe("2026-07-16T12:00:00Z");
    expect(time.getAttribute("title")).toBe("2026-07-16T12:00:00Z");
    expect(time.getAttribute("aria-label")).toContain(
      "exact time 2026-07-16T12:00:00Z"
    );
  });

  it("refreshes mounted relative times through the shared clock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    render(<RelativeTime timestamp="2026-07-16T15:58:30Z" />);
    expect(screen.getByText("2 minutes ago")).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText("3 minutes ago")).toBeTruthy();
  });

  it("rejects values outside the public date-time boundary", () => {
    expect(() => formatRelativeTime("not-a-date", NOW)).toThrow(
      "Relative time requires a PublicDateTime value."
    );
    expect(() => formatRelativeTime("2026-07-16T16:00:00Z", Number.NaN)).toThrow(
      "Relative time clock must be finite milliseconds."
    );
  });
});
