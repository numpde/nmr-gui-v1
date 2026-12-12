// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InteractiveCard } from "../../../src/features/workspace/InteractiveCard";
import { NotificationQueue } from "../../../src/ui/NotificationQueue";
import { ReferenceNotificationContext, useNotificationQueue } from "../../../src/ui/use-notification-queue";

const first = "job:0123456789abcdefghijklmnopqrstuvwxyz";
const second = "job:9876543210zyxwvutsrqponmlkjihgfedcba";
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function Page({ value = first, activate = vi.fn() }) {
  const notices = useNotificationQueue();
  return <ReferenceNotificationContext.Provider value={notices.showReference}>
    <main tabIndex={-1}><InteractiveCard reference={{ value, label: "Job reference" }}
      heading={<strong>Spectrum prediction</strong>}
      activation={{ label: "Select job", selected: false, disabled: false, onActivate: activate }}>
      <p>Analysis</p>
    </InteractiveCard></main>
    <NotificationQueue queue={notices.queue} dismiss={notices.dismiss}
      restorePageFocus={() => document.querySelector<HTMLElement>("main")?.focus()} />
  </ReferenceNotificationContext.Provider>;
}

function toast(value: string) {
  const code = within(screen.getByRole("region", { name: "Notifications" })).getByLabelText(value);
  const group = code.closest<HTMLElement>('[role="group"]');
  if (!group) throw new Error("The reference needs its named notification group.");
  return group;
}

it("opens a contextual toast without copying or selecting the card, then copies the exact value", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  const activate = vi.fn();
  render(<Page activate={activate} />);
  const trigger = screen.getByRole("button", { name: "Show Job reference" });
  trigger.focus();
  fireEvent.click(trigger);
  const notice = toast(first);
  expect(notice.getAttribute("aria-label")).toBe("Job reference");
  expect(within(notice).getByLabelText(first).textContent).toBe(first);
  expect(writeText).not.toHaveBeenCalled();
  expect(activate).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  const copy = within(notice).getByRole("button", { name: "Copy Job reference" });
  expect(document.activeElement).toBe(copy);
  fireEvent.click(copy);
  await waitFor(() => expect(writeText).toHaveBeenCalledExactlyOnceWith(first));
  await within(notice).findByText("Copied");
  fireEvent.click(within(notice).getByRole("button", { name: /^Dismiss notification:/ }));
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});

it("keeps failed copying recoverable with the full reference still available", async () => {
  const writeText = vi.fn().mockRejectedValue(new Error("Clipboard denied"));
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Show Job reference" }));
  const notice = toast(first);
  fireEvent.click(within(notice).getByRole("button", { name: "Copy Job reference" }));
  await within(notice).findByText("Copy failed");
  expect(within(notice).getByLabelText(first).textContent).toBe(first);
  expect(within(notice).getByRole<HTMLButtonElement>("button", { name: "Copy Job reference" }).disabled).toBe(false);
  writeText.mockResolvedValueOnce(undefined);
  fireEvent.click(within(notice).getByRole("button", { name: "Copy Job reference" }));
  await within(notice).findByText("Copied");
  expect(writeText.mock.calls).toEqual([[first], [first]]);
});

it("keeps a notice bound to the inspected reference when the source card changes", async () => {
  let finish!: () => void;
  const writeText = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  const view = render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Show Job reference" }));
  const previous = toast(first);
  fireEvent.click(within(previous).getByRole("button", { name: "Copy Job reference" }));
  view.rerender(<Page value={second} />);
  fireEvent.click(screen.getByRole("button", { name: "Show Job reference" }));
  const current = toast(second);
  await act(async () => finish());
  expect(writeText).toHaveBeenCalledExactlyOnceWith(first);
  expect(within(previous).getByLabelText(first).textContent).toBe(first);
  expect(within(current).getByLabelText(second).textContent).toBe(second);
  expect(within(current).queryByText("Copied")).toBeNull();
});

it("refreshes the requested reference notice without stacking duplicates", () => {
  render(<Page />);
  const trigger = screen.getByRole("button", { name: "Show Job reference" });
  fireEvent.click(trigger);
  fireEvent.click(trigger);
  expect(screen.getAllByRole("group", { name: "Job reference" })).toHaveLength(1);
  expect(document.activeElement).toBe(within(toast(first)).getByRole("button", { name: "Copy Job reference" }));
});
