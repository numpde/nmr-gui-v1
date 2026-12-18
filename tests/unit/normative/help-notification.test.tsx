// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { InformationButton } from "../../../src/features/workspace/InformationButton";
import { InteractiveCard } from "../../../src/features/workspace/InteractiveCard";
import { NotificationQueue } from "../../../src/ui/NotificationQueue";
import { HelpNotificationContext, useNotificationQueue } from "../../../src/ui/use-notification-queue";

afterEach(cleanup);

function Page({ activate = vi.fn() }) {
  const notices = useNotificationQueue();
  return <HelpNotificationContext.Provider value={notices.showHelp}>
    <main tabIndex={-1}>
      <InteractiveCard reference={null}
        heading={<><strong>Projects</strong><InformationButton label="Projects" description="A project groups related jobs." /></>}
        activation={{ label: "Select project", selected: false, disabled: false, onActivate: activate }}>
        <p>Project details</p>
      </InteractiveCard>
      <InformationButton label="Jobs" description="Jobs hold the input for analysis." />
      <label>Project name<input /></label>
      <button onClick={() => notices.report({ message: "Background request failed.", tone: "error" })}>Report outcome</button>
    </main>
    <NotificationQueue queue={notices.queue} dismiss={notices.dismiss}
      restorePageFocus={() => document.querySelector<HTMLElement>("main")?.focus()} />
  </HelpNotificationContext.Provider>;
}

it("opens help only on activation without selecting its containing card", () => {
  const activate = vi.fn();
  render(<Page activate={activate} />);
  const trigger = screen.getByRole("button", { name: "About Projects" });
  fireEvent.mouseEnter(trigger);
  act(() => trigger.focus());
  expect(screen.queryByRole("region", { name: "Notifications" })).toBeNull();
  fireEvent.click(trigger);
  const help = screen.getByRole("group", { name: "About Projects" });
  expect(within(help).getByText("A project groups related jobs.")).toBeTruthy();
  expect(document.activeElement).toBe(help);
  expect(activate).not.toHaveBeenCalled();
});

it("reuses one help panel and returns to the latest source when Escape closes it", async () => {
  render(<Page />);
  const projects = screen.getByRole("button", { name: "About Projects" });
  const jobs = screen.getByRole("button", { name: "About Jobs" });
  fireEvent.click(projects);
  fireEvent.click(projects);
  const host = screen.getByRole("region", { name: "Notifications" });
  expect(within(host).getAllByRole("group")).toHaveLength(1);
  fireEvent.click(jobs);
  const help = within(host).getByRole("group", { name: "About Jobs" });
  expect(within(host).queryByRole("group", { name: "About Projects" })).toBeNull();
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(document.activeElement).toBe(help);
  fireEvent.keyDown(help, { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(jobs));
  expect(screen.queryByRole("region", { name: "Notifications" })).toBeNull();
});

it("returns to the help source even after editing elsewhere and while another notice remains", async () => {
  render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Report outcome" }));
  const trigger = screen.getByRole("button", { name: "About Projects" });
  fireEvent.click(trigger);
  const help = screen.getByRole("group", { name: "About Projects" });
  act(() => screen.getByRole("textbox", { name: "Project name" }).focus());
  const dismiss = within(help).getByRole("button", { name: "Dismiss notification: About Projects" });
  act(() => dismiss.focus());
  fireEvent.click(dismiss);
  await waitFor(() => expect(document.activeElement).toBe(trigger));
  const host = screen.getByRole("region", { name: "Notifications" });
  expect(within(host).getByText("Background request failed.")).toBeTruthy();
  expect(within(host).queryByRole("group", { name: "About Projects" })).toBeNull();
});
