// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WorkspaceNotificationQueue } from "../../../src/features/workspace/WorkspaceNotificationQueue";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("WorkspaceNotificationQueue", () => {
  it("announces only newly added outcomes while showing every retained one", async () => {
    const dismiss = vi.fn();
    const view = render(<WorkspaceNotificationQueue queue={[]} dismiss={dismiss} />);
    expect(screen.getByLabelText("Notification announcements").textContent)
      .toBe("");
    expect(screen.getByLabelText(
      "Urgent notification announcements"
    ).textContent).toBe("");

    const error = { id: "error", message: "It failed.", tone: "error" as const };
    const success = {
      id: "success", message: "It worked.", tone: "success" as const
    };
    view.rerender(<WorkspaceNotificationQueue
      queue={[error]}
      dismiss={dismiss}
    />);
    await waitFor(() => expect(screen.getByLabelText(
      "Urgent notification announcements"
    ).textContent).toBe("It failed."));

    view.rerender(<WorkspaceNotificationQueue
      queue={[error, success]}
      dismiss={dismiss}
    />);
    const host = screen.getByRole("region", { name: "Notifications" });
    expect(within(host).getByText("It failed.")).toBeTruthy();
    expect(within(host).getByText("It worked.")).toBeTruthy();
    await waitFor(() => expect(screen.getByLabelText(
      "Notification announcements"
    ).textContent).toBe("It worked."));

    fireEvent.click(within(within(host).getByText("It worked.").parentElement!)
      .getByRole("button", {
      name: "Dismiss notification: It worked."
      }));
    expect(dismiss).toHaveBeenCalledWith("success");

    view.rerender(<WorkspaceNotificationQueue queue={[error]} dismiss={dismiss} />);
    expect(screen.getByLabelText("Notification announcements").textContent)
      .toBe("It worked.");
  });

  it("pauses a success timeout for hover, focus, and a hidden document", () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get")
      .mockReturnValue("visible");
    const dismiss = vi.fn();
    render(<WorkspaceNotificationQueue
      queue={[
        { id: "success", message: "It worked.", tone: "success" },
        { id: "error", message: "It failed.", tone: "error" }
      ]}
      dismiss={dismiss}
    />);
    const successMessage = within(screen.getByRole("region", {
      name: "Notifications"
    })).getByText("It worked.");
    const successCard = successMessage.parentElement!;
    const successDismiss = within(successCard).getByRole("button", {
      name: "Dismiss notification: It worked."
    });
    expect(successDismiss.title).toBe("Dismiss notification");

    act(() => vi.advanceTimersByTime(1_000));
    fireEvent.mouseEnter(successCard);
    act(() => vi.advanceTimersByTime(1_000));
    fireEvent.mouseLeave(successCard);

    act(() => vi.advanceTimersByTime(1_000));
    fireEvent.focus(successDismiss);
    act(() => vi.advanceTimersByTime(1_000));
    fireEvent.blur(successDismiss);

    act(() => vi.advanceTimersByTime(1_000));
    visibility.mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    act(() => vi.advanceTimersByTime(1_000));
    visibility.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));

    act(() => vi.advanceTimersByTime(3_999));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(dismiss).toHaveBeenCalledWith("success");
  });
});
