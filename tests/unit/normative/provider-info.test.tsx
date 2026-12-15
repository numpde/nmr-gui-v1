// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ProviderInfo } from "../../../src/features/workspace/ProviderInfo";
import { NotificationQueue } from "../../../src/ui/NotificationQueue";
import { HelpNotificationContext, useNotificationQueue } from "../../../src/ui/use-notification-queue";

afterEach(cleanup);

function Page({ description }: { description: string }) {
  const notices = useNotificationQueue();
  return <HelpNotificationContext.Provider value={notices.showHelp}>
    <main tabIndex={-1}><ProviderInfo description={description} label="Example provider" /></main>
    <NotificationQueue queue={notices.queue} dismiss={notices.dismiss}
      restorePageFocus={() => document.querySelector<HTMLElement>("main")?.focus()} />
  </HelpNotificationContext.Provider>;
}

describe("ProviderInfo", () => {
  it("opens help before offering the first safe website link", () => {
    const description =
      "Details at https://user:secret@example.test/private, then https://example.test/about).";
    render(<Page description={description} />);
    expect(screen.queryByRole("link")).toBeNull();
    const information = screen.getByRole("button", { name: "About Example provider" });
    expect(information.getAttribute("type")).toBe("button");
    fireEvent.click(information);
    const help = screen.getByRole("group", { name: "About Example provider" });
    const link = within(help).getByRole("link", { name: "Open website" });
    expect(link.getAttribute("href")).toBe("https://example.test/about");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(within(help).getByText(description)).toBeTruthy();
  });

  it("offers a help button without a safe web URL", () => {
    const description = "Contact javascript:alert(1) or www.example.test.";
    render(<Page description={description} />);

    const info = screen.getByRole("button", { name: "About Example provider" });
    expect(info.getAttribute("type")).toBe("button");
    fireEvent.click(info);
    const help = screen.getByRole("group", { name: "About Example provider" });
    expect(within(help).getByText(description)).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
