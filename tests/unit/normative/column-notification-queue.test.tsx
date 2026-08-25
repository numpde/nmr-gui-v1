// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ColumnNotificationQueue } from "../../../src/features/workspace/ColumnNotificationQueue";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ColumnNotificationQueue", () => {
  it("pauses the current report while its host is hovered or focused", () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get")
      .mockReturnValue("visible");
    const dismiss = vi.fn();
    const view = render(<ColumnNotificationQueue
      queue={[]}
      dismiss={dismiss}
    />);
    expect(screen.getByRole("status").textContent).toBe("");
    view.rerender(<ColumnNotificationQueue
      queue={[{
        id: "first",
        topic: "first",
        message: "First.",
        tone: "success"
      }]}
      dismiss={dismiss}
    />);
    const host = screen.getByRole("region", { name: "Notifications" });

    fireEvent.mouseEnter(host);
    view.rerender(<ColumnNotificationQueue
      queue={[{
        id: "second",
        topic: "second",
        message: "Second.",
        tone: "success"
      }]}
      dismiss={dismiss}
    />);
    act(() => vi.advanceTimersByTime(7_000));
    expect(dismiss).not.toHaveBeenCalled();

    fireEvent.mouseLeave(host);
    fireEvent.focus(screen.getByRole("button", { name: "Dismiss notification" }));
    act(() => vi.advanceTimersByTime(7_000));
    expect(dismiss).not.toHaveBeenCalled();

    fireEvent.blur(screen.getByRole("button", { name: "Dismiss notification" }));
    visibility.mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    act(() => vi.advanceTimersByTime(7_000));
    expect(dismiss).not.toHaveBeenCalled();

    visibility.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));
    act(() => vi.advanceTimersByTime(7_000));
    expect(dismiss).toHaveBeenCalledWith("second");

    dismiss.mockClear();
    view.rerender(<ColumnNotificationQueue
      queue={[{
        id: "error",
        topic: "failure",
        message: "It failed.",
        tone: "error"
      }]}
      dismiss={dismiss}
    />);
    const errorHost = screen.getByRole("region", { name: "Notifications" });
    expect(within(errorHost).getByText("It failed.").parentElement?.dataset.tone)
      .toBe("error");
    act(() => vi.advanceTimersByTime(7_000));
    expect(dismiss).not.toHaveBeenCalled();
  });
});
