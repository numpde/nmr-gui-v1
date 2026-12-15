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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NotificationQueue } from "../../../src/ui/NotificationQueue";
import { enqueueNotification, type Notification } from "../../../src/ui/notification-queue";

beforeEach(() => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("pauses reference expiry while Copy is focused and resumes after focus leaves", () => {
  vi.useFakeTimers();
  const dismiss = vi.fn();
  render(<><button>Continue editing</button><NotificationQueue restorePageFocus={vi.fn()} dismiss={dismiss}
    queue={[{ id: "reference", kind: "reference", reference: { label: "Job reference", value: "job:exact" }, tone: "info" }]} /></>);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Copy Job reference" }));
  act(() => vi.advanceTimersByTime(60_000));
  expect(dismiss).not.toHaveBeenCalled();
  act(() => screen.getByRole("button", { name: "Continue editing" }).focus());
  act(() => vi.advanceTimersByTime(6_999));
  expect(dismiss).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(dismiss).toHaveBeenCalledExactlyOnceWith("reference");
});

it("keeps requested help after focus leaves while ordinary information still expires", () => {
  vi.useFakeTimers();
  const dismiss = vi.fn();
  render(<><button>Continue editing</button><NotificationQueue restorePageFocus={vi.fn()} dismiss={dismiss}
    queue={[
      { id: "help", kind: "help", help: { title: "About Projects", description: "A project groups related jobs." }, tone: "info" },
      { id: "update", message: "The GUI has changed.", tone: "info" }
    ]} /></>);
  act(() => screen.getByRole("button", { name: "Continue editing" }).focus());
  act(() => vi.advanceTimersByTime(60_000));
  expect(dismiss).toHaveBeenCalledExactlyOnceWith("update");
  expect(screen.getByRole("group", { name: "About Projects" })).toBeTruthy();
});

it.each(["copy", "dismiss"] as const)("recovers focus when a reference %s control is evicted by an ordinary outcome", async owner => {
  const reference: Notification = { id: "reference", kind: "reference", reference: { label: "Job reference", value: "job:exact" }, tone: "info" };
  const queue: readonly Notification[] = [reference, ...["one", "two", "three"].map(id => ({ id, message: `${id} failed.`, tone: "error" as const }))];
  const props = { dismiss: vi.fn(), restorePageFocus: vi.fn() };
  const view = render(<NotificationQueue {...props} queue={queue} />);
  act(() => screen.getByRole("button", { name: owner === "copy" ? "Copy Job reference" : "Dismiss notification: Job reference: job:exact" }).focus());
  view.rerender(<NotificationQueue {...props} queue={enqueueNotification(queue, { id: "new", message: "Saved.", tone: "success" })} />);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Dismiss notification: one failed." })));
  expect(props.restorePageFocus).not.toHaveBeenCalled();
});

it.each(["notification", "editor", "background"] as const)("preserves %s focus when a new outcome replaces the oldest success", async owner => {
  const queue: readonly Notification[] = [
    { id: "saved", message: "Saved.", tone: "success" },
    ...["one", "two", "three"].map(id => ({ id, message: `${id} failed.`, tone: "error" as const }))
  ];
  const props = { dismiss: vi.fn(), restorePageFocus: vi.fn() };
  const renderView = (items: readonly Notification[]) => <><button>Continue editing</button>
    <NotificationQueue {...props} queue={items} /></>;
  const view = render(renderView(queue));
  const focused = screen.getByRole("button", { name: owner === "editor" ? "Continue editing" : "Dismiss notification: Saved." });
  act(() => focused.focus());
  if (owner === "background") act(() => focused.blur());
  view.rerender(renderView(enqueueNotification(queue,
    { id: "new", message: "New outcome.", tone: "success" })));
  await new Promise(resolve => requestAnimationFrame(resolve));
  await waitFor(() => expect(document.activeElement).toBe(owner === "background" ? document.body :
    screen.getByRole("button", { name: owner === "notification" ? "Dismiss notification: one failed." : "Continue editing" })));
  expect(screen.queryByRole("button", { name: "Dismiss notification: Saved." })).toBeNull();
  expect(props.dismiss).not.toHaveBeenCalled();
  expect(props.restorePageFocus).not.toHaveBeenCalled();
});

describe("NotificationQueue", () => {
  it("gives toasts created in a visible background window their full lifetime on return", () => {
    vi.useFakeTimers();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    vi.mocked(document.hasFocus).mockReturnValue(false);
    const dismiss = vi.fn();
    render(<NotificationQueue restorePageFocus={vi.fn()} dismiss={dismiss}
      queue={[
        { id: "success", message: "Saved.", tone: "success" },
        { id: "info", message: "The GUI has changed.", tone: "info" },
        { id: "error", message: "Failed.", tone: "error" }
      ]} />);
    act(() => vi.advanceTimersByTime(60_000));
    expect(dismiss).not.toHaveBeenCalled();
    vi.mocked(document.hasFocus).mockReturnValue(true);
    fireEvent(window, new Event("focus"));
    act(() => vi.advanceTimersByTime(6_999));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(dismiss.mock.calls).toEqual([["success"], ["info"]]);
    act(() => vi.advanceTimersByTime(60_000));
    expect(dismiss).not.toHaveBeenCalledWith("error");
  });

  it.each(["success", "info"] as const)("preserves a %s toast's remaining time across repeated window switches", tone => {
    vi.useFakeTimers();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const dismiss = vi.fn();
    render(<NotificationQueue restorePageFocus={vi.fn()} dismiss={dismiss}
      queue={[{ id: "notice", message: "Outcome.", tone }]} />);
    for (const elapsed of [1_000, 2_000]) {
      act(() => vi.advanceTimersByTime(elapsed));
      vi.mocked(document.hasFocus).mockReturnValue(false);
      fireEvent(window, new Event("blur"));
      act(() => vi.advanceTimersByTime(60_000));
      expect(dismiss).not.toHaveBeenCalled();
      vi.mocked(document.hasFocus).mockReturnValue(true);
      fireEvent(window, new Event("focus"));
    }
    act(() => vi.advanceTimersByTime(3_999));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith("notice");
  });

  it.each(["success", "info"] as const)("resumes a %s toast only after every overlapping pause clears", tone => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    const dismiss = vi.fn();
    render(<NotificationQueue restorePageFocus={vi.fn()} dismiss={dismiss}
      queue={[{ id: "notice", message: "Outcome.", tone }]} />);
    const control = screen.getByRole("button", { name: "Dismiss notification: Outcome." });
    const card = control.parentElement!;
    act(() => vi.advanceTimersByTime(1_000));
    vi.mocked(document.hasFocus).mockReturnValue(false);
    fireEvent(window, new Event("blur"));
    visibility.mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    fireEvent.mouseEnter(card);
    fireEvent.focus(control);
    visibility.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));
    act(() => vi.advanceTimersByTime(10_000));
    expect(dismiss).not.toHaveBeenCalled();
    vi.mocked(document.hasFocus).mockReturnValue(true);
    fireEvent(window, new Event("focus"));
    act(() => vi.advanceTimersByTime(10_000));
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.mouseLeave(card);
    act(() => vi.advanceTimersByTime(10_000));
    expect(dismiss).not.toHaveBeenCalled();
    fireEvent.blur(control);
    act(() => vi.advanceTimersByTime(5_999));
    expect(dismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(dismiss).toHaveBeenCalledExactlyOnceWith("notice");
  });

  it("announces only newly added outcomes while showing every retained one", async () => {
    const dismiss = vi.fn();
    const view = render(<NotificationQueue restorePageFocus={vi.fn()} queue={[]} dismiss={dismiss} />);
    expect(screen.getByLabelText("Notification announcements").textContent)
      .toBe("");
    expect(screen.getByLabelText(
      "Urgent notification announcements"
    ).textContent).toBe("");

    const error = { id: "error", message: "It failed.", tone: "error" as const };
    const success = {
      id: "success", message: "It worked.", tone: "success" as const
    };
    view.rerender(<NotificationQueue restorePageFocus={vi.fn()}
      queue={[error]}
      dismiss={dismiss}
    />);
    await waitFor(() => expect(screen.getByLabelText(
      "Urgent notification announcements"
    ).textContent).toBe("It failed."));

    view.rerender(<NotificationQueue restorePageFocus={vi.fn()}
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

    view.rerender(<NotificationQueue restorePageFocus={vi.fn()} queue={[error]} dismiss={dismiss} />);
    expect(screen.getByLabelText("Notification announcements").textContent)
      .toBe("It worked.");
  });

  it.each(["success", "info"] as const)("pauses a %s timeout for hover, focus, and a hidden document", tone => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, "visibilityState", "get")
      .mockReturnValue("visible");
    const dismiss = vi.fn();
    render(<NotificationQueue restorePageFocus={vi.fn()}
      queue={[
        { id: "success", message: "It worked.", tone },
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

it("announces every new outcome in a batch without reannouncing on dismissal", () => {
  const props = { dismiss: vi.fn(), restorePageFocus: vi.fn() };
  const items = [
    { id: "one", message: "First failed.", tone: "error" as const },
    { id: "two", message: "Second failed.", tone: "error" as const },
    { id: "three", message: "Saved.", tone: "success" as const }
  ];
  const view = render(<NotificationQueue {...props} queue={items} />);
  const urgent = screen.getByLabelText("Urgent notification announcements");
  expect(urgent.textContent).toBe("First failed. Second failed.");
  expect(screen.getByLabelText("Notification announcements").textContent).toBe("Saved.");
  const announced = urgent.firstChild;
  view.rerender(<NotificationQueue {...props} queue={[items[1]!]} />);
  expect(urgent.firstChild).toBe(announced);
});

it.each(["available", "hidden", "removed"] as const)(
  "restores focus after the last focused toast is dismissed with an %s return target", async availability => {
    const restorePageFocus = vi.fn();
    const dismiss = vi.fn();
    const item = { id: "error", message: "Failed.", tone: "error" as const };
    function View({ show, keepOutside = true }: { show: boolean; keepOutside?: boolean }) {
      return <>{keepOutside ? <button>Continue editing</button> : null}<NotificationQueue
        queue={show ? [item] : []} dismiss={dismiss} restorePageFocus={restorePageFocus} /></>;
    }
    const view = render(<View show />);
    const outside = screen.getByRole("button", { name: "Continue editing" });
    act(() => outside.focus());
    const control = screen.getByRole("button", { name: "Dismiss notification: Failed." });
    act(() => control.focus());
    if (availability === "hidden") outside.hidden = true;
    if (availability === "removed") view.rerender(<View show keepOutside={false} />);
    fireEvent.click(control);
    view.rerender(<View show={false} keepOutside={availability !== "removed"} />);
    await waitFor(() => availability === "available"
      ? expect(document.activeElement).toBe(outside)
      : expect(restorePageFocus).toHaveBeenCalledOnce());
  }
);

it("does not move focus when another notification is dismissed without owning focus", async () => {
  const props = { dismiss: vi.fn(), restorePageFocus: vi.fn() };
  const queue = [
    { id: "one", message: "First failed.", tone: "error" as const },
    { id: "two", message: "Second failed.", tone: "error" as const }
  ];
  const view = render(<><button>Continue editing</button><NotificationQueue {...props} queue={queue} /></>);
  const outside = screen.getByRole("button", { name: "Continue editing" });
  act(() => outside.focus());
  fireEvent.click(screen.getByRole("button", { name: "Dismiss notification: First failed." }));
  view.rerender(<><button>Continue editing</button><NotificationQueue {...props} queue={[queue[1]!]} /></>);
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(document.activeElement).toBe(outside);
  expect(props.restorePageFocus).not.toHaveBeenCalled();
});

it("does not reclaim focus if the user moves before dismissal restoration runs", () => {
  let restore: FrameRequestCallback | undefined;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => { restore = callback; return 1; });
  const props = { dismiss: vi.fn(), restorePageFocus: vi.fn() };
  const queue = [{ id: "one", message: "Failed.", tone: "error" as const }];
  const renderView = (show: boolean) => <><button>First field</button><button>Another field</button>
    <NotificationQueue {...props} queue={show ? queue : []} /></>;
  const view = render(renderView(true));
  act(() => screen.getByRole("button", { name: "First field" }).focus());
  const dismiss = screen.getByRole("button", { name: "Dismiss notification: Failed." });
  act(() => dismiss.focus());
  fireEvent.click(dismiss);
  view.rerender(renderView(false));
  const next = screen.getByRole("button", { name: "Another field" });
  act(() => next.focus());
  act(() => restore?.(0));
  expect(document.activeElement).toBe(next);
  expect(props.restorePageFocus).not.toHaveBeenCalled();
});


it("announces info politely and dismisses it with the ordinary transient lifetime", () => {
  vi.useFakeTimers();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const dismiss = vi.fn();
  render(<NotificationQueue restorePageFocus={vi.fn()}
    queue={[{ id: "info", message: "The GUI has changed. Reload when convenient.", tone: "info" }]}
    dismiss={dismiss} />);
  expect(screen.getByLabelText("Notification announcements").textContent)
    .toBe("The GUI has changed. Reload when convenient.");
  expect(screen.getByLabelText("Urgent notification announcements").textContent).toBe("");
  act(() => vi.advanceTimersByTime(7_000));
  expect(dismiss).toHaveBeenCalledExactlyOnceWith("info");
});
