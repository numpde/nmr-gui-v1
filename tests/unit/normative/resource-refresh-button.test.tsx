// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ResourceRefreshButton } from "../../../src/features/workspace/ResourceRefreshButton";
import { createRefreshableResource } from "../../../src/features/workspace/refreshable-resource";
import { createPublishedStateController } from "../../../src/ui/published-state-controller";

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  vi.spyOn(performance, "now").mockImplementation(() => Date.now());
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
function setup(watchCompletion: "change" | "deadline" = "change") {
  const source = createPublishedStateController({ scope: { project: "a" }, observation: undefined });
  const refresh = vi.fn();
  const resource = createRefreshableResource({ watchCompletion, ...source, refresh });
  const view = render(<ResourceRefreshButton resource={resource} label="Refresh" busy={false} disabled={false} />);
  return { source, refresh, resource, view, button: screen.getByRole("button", { name: "Refresh" }) };
}
it("arms during a busy first request, then stops without dispatching another read", () => {
  const { resource, refresh, button, view } = setup();
  fireEvent.click(button, { detail: 1 });
  view.rerender(<ResourceRefreshButton resource={resource} label="Refresh" busy disabled />);
  expect((button as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(button, { detail: 2 });
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(refresh).toHaveBeenCalledOnce();
  act(() => vi.advanceTimersByTime(10_000));
  expect(refresh).toHaveBeenCalledTimes(2);
  fireEvent.click(button, { detail: 1 });
  act(() => vi.advanceTimersByTime(60_000));
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(button.getAttribute("aria-pressed")).toBe("false");
});
it("refreshes a newly selected scope even within the previous double activation window", () => {
  const { source, refresh, button } = setup();
  fireEvent.click(button, { detail: 1 });
  act(() => source.publish({ scope: { project: "b" }, observation: undefined }));
  fireEvent.click(button, { detail: 2 });
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(button.getAttribute("aria-pressed")).toBe("false");
});
it("supports explicit keyboard watching and suppresses held-key repeat", () => {
  const { refresh, button, resource } = setup();
  fireEvent.keyDown(button, { key: "Enter", repeat: true });
  expect(refresh).not.toHaveBeenCalled();
  fireEvent.keyDown(button, { key: "Enter", shiftKey: true });
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(refresh).toHaveBeenCalledOnce();
  fireEvent.click(button, { detail: 0 });
  expect(resource.read().status).toBe("idle");
});
it("does not bypass an idle blocked action through the keyboard shortcut", () => {
  const { resource, refresh, view, button } = setup();
  view.rerender(<ResourceRefreshButton resource={resource} label="Refresh" busy={false} disabled={false} blocked />);
  fireEvent.keyDown(button, { key: "Enter", shiftKey: true });
  fireEvent.click(button);
  expect(refresh).not.toHaveBeenCalled();
});

it("describes the declared deadline watch without promising a stop on data changes", () => {
  const { resource, button } = setup("deadline");
  expect(button.title).not.toContain("until data changes");
  fireEvent.keyDown(button, { key: "Enter", shiftKey: true });
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(button.title).not.toContain("until data changes");
  expect(button.getAttribute("aria-description")).not.toContain("until data changes");
  resource.dispose();
});
