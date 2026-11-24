// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  formatRelativeTime,
  formatTimestampForDisplay
} from "../../../src/features/relative-time-format";
import { RelativeTime } from "../../../src/features/RelativeTime";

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

  it("preserves the API timestamp as metadata and presents second precision", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    render(<RelativeTime timestamp="2026-07-16T12:00:00.123456Z" />);

    const time = screen.getByText("4 hours ago");
    expect(time.tagName).toBe("TIME");
    expect(time.getAttribute("datetime")).toBe("2026-07-16T12:00:00.123456Z");
    expect(time.getAttribute("title")).toBe("2026-07-16T12:00:00Z");
    expect(time.getAttribute("aria-label")).toContain(
      "time 2026-07-16T12:00:00Z"
    );
  });

  it("removes only API fractional-second precision from displayed times", () => {
    expect(formatTimestampForDisplay("2026-07-16T12:00:00.123456Z"))
      .toBe("2026-07-16T12:00:00Z");
    expect(formatTimestampForDisplay("2026-07-16T12:00:00Z"))
      .toBe("2026-07-16T12:00:00Z");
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

  it("suspends the shared clock while the document is hidden", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const visibility = vi.spyOn(document, "visibilityState", "get")
      .mockReturnValue("visible");
    const view = render(
      <StrictMode>
        <RelativeTime timestamp="2026-07-16T15:58:30Z" />
        <RelativeTime timestamp="2026-07-16T12:00:00Z" />
      </StrictMode>
    );
    expect(vi.getTimerCount()).toBe(1);
    expect(screen.getByText("2 minutes ago")).toBeTruthy();

    visibility.mockReturnValue("hidden");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(vi.getTimerCount()).toBe(0);
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByText("2 minutes ago")).toBeTruthy();

    visibility.mockReturnValue("visible");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(vi.getTimerCount()).toBe(1);
    expect(screen.getByText("3 minutes ago")).toBeTruthy();
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByText("4 minutes ago")).toBeTruthy();
    view.rerender(
      <StrictMode>
        <RelativeTime timestamp="2026-07-16T15:58:30Z" />
      </StrictMode>
    );
    expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(vi.getTimerCount()).toBe(0);
    visibility.mockRestore();
  });

  it("uses current time for a later-mounted timestamp", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { rerender } = render(
      <RelativeTime timestamp="2026-07-16T16:00:00Z" />
    );

    vi.setSystemTime(NOW + 1_000);
    rerender(
      <>
        <RelativeTime timestamp="2026-07-16T16:00:00Z" />
        <RelativeTime timestamp="2026-07-16T16:00:01Z" />
      </>
    );

    expect(screen.getAllByText("less than a minute ago")).toHaveLength(2);
    expect(screen.queryByText("in less than a minute")).toBeNull();
  });

  it("uses current time when a mounted timestamp changes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { rerender } = render(
      <RelativeTime timestamp="2026-07-16T16:00:00Z" />
    );

    vi.setSystemTime(NOW + 1_000);
    rerender(<RelativeTime timestamp="2026-07-16T16:00:01Z" />);

    expect(screen.getByText("less than a minute ago")).toBeTruthy();
    expect(screen.queryByText("in less than a minute")).toBeNull();
  });

  it("accepts a newer shared sample when the clock returns to an earlier value", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const { rerender } = render(
      <RelativeTime timestamp="2026-07-16T15:58:30Z" />
    );
    expect(screen.getByText("2 minutes ago")).toBeTruthy();

    vi.setSystemTime(NOW + 60_000);
    rerender(<RelativeTime timestamp="2026-07-16T15:58:31Z" />);
    expect(screen.getByText("2 minutes ago")).toBeTruthy();
    vi.setSystemTime(NOW);
    act(() => document.dispatchEvent(new Event("visibilitychange")));

    expect(screen.getByText("1 minute ago")).toBeTruthy();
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
