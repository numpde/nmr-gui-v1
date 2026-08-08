// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LastRefreshed } from "../../../src/features/workspace/LastRefreshed";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("LastRefreshed", () => {
  it("shows relative recency while preserving the exact accepted timestamp", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse("2026-08-08T09:05:00Z"));

    render(<LastRefreshed timestamp="2026-08-08T09:00:00Z" />);

    expect(screen.getByText(/Last refreshed/).textContent).toBe(
      "Last refreshed 5 minutes ago"
    );
    const time = screen.getByText("5 minutes ago");
    expect(time.getAttribute("datetime")).toBe("2026-08-08T09:00:00Z");
    expect(time.getAttribute("aria-label")).toBe(
      "5 minutes ago; time 2026-08-08T09:00:00Z"
    );
  });

  it("can disambiguate an independently refreshed nested list", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse("2026-08-08T09:05:00Z"));

    render(
      <LastRefreshed
        timestamp="2026-08-08T09:00:00Z"
        subject="Analysis kinds"
      />
    );

    expect(screen.getByText(/Analysis kinds last refreshed/).textContent).toBe(
      "Analysis kinds last refreshed 5 minutes ago"
    );
  });

  it("renders no freshness claim before a successful refresh", () => {
    const { container } = render(<LastRefreshed timestamp={null} />);

    expect(container.childElementCount).toBe(0);
  });
});
