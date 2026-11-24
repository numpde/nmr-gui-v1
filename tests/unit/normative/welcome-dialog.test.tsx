// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WelcomeDialog, type WelcomeEligibility } from "../../../src/ui/WelcomeDialog";
import type { RememberedSigningCredentialSnapshot } from "../../../src/auth/remembered-signing-credential";
import { testWorkspacePorts, Workspace } from "../helpers/workspace-ports";

const key = "nmr-gui:welcome-shown-at";
const dismissedKey = "nmr-gui:welcome-dismissed";
const manualKey = "nmr-gui:welcome-manually-opened";
const now = 1_800_000_000_000;

function Welcome({ hasCredentials, loginStarted }: WelcomeEligibility) {
  return <WelcomeDialog apiOrigin="https://api.example.test" eligibility={{ hasCredentials, loginStarted }}
    manualOpen={false} onClose={() => {}} />;
}

afterEach(() => {
  cleanup();
  localStorage.removeItem(key);
  localStorage.removeItem(dismissedKey);
  localStorage.removeItem(manualKey);
  vi.restoreAllMocks();
});

describe("first-visit welcome", () => {
  it("waits for credential storage, then shows once and records when shown", async () => {
    vi.spyOn(Date, "now").mockReturnValue(now);
    let finishRead!: (snapshot: RememberedSigningCredentialSnapshot) => void;
    const store = {
      ...testWorkspacePorts().rememberedSigningCredentialStore,
      read: () => new Promise<RememberedSigningCredentialSnapshot>((resolve) => { finishRead = resolve; })
    };
    render(<Workspace runtimeConfig={{ nmrApiOrigin: "https://api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store }} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
    await waitFor(() => expect(finishRead).toBeDefined());
    await act(async () => finishRead({ revision: 0, credentials: [] }));
    const dialog = await screen.findByRole("dialog", { name: "Welcome" });
    expect(dialog.textContent).toContain("NMR measurements");
    expect(localStorage.getItem(key)).toBe(String(now));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(localStorage.getItem(dismissedKey)).toBe("yes");
  });

  it("starts focus at the title so long content opens from the beginning", async () => {
    render(<WelcomeDialog apiOrigin="https://api.example.test" manualOpen onClose={() => {}} />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Welcome" })));
  });

  it("links human guidance and agent discovery separately, and opens credential contact as email", () => {
    render(<WelcomeDialog apiOrigin="https://api.example.test" manualOpen onClose={() => {}} />);
    const guide = screen.getByRole("link", { name: "For humans (opens in a new tab)" });
    expect(guide.getAttribute("href")).toBe("/about");
    const internalHtmlLinks = screen.getAllByRole("link")
      .map(link => new URL((link as HTMLAnchorElement).href))
      .filter(url => url.origin === window.location.origin && url.pathname.endsWith(".html"));
    expect(internalHtmlLinks).toEqual([]);
    const discovery = screen.getByRole("link", { name: "For agents (opens in a new tab)" });
    expect(discovery.getAttribute("href")).toBe("https://api.example.test/.well-known/api-catalog");
    const video = screen.getByRole("link", { name: "Watch a walkthrough (opens in a new tab)" });
    expect(video.getAttribute("href")).toBe("https://youtu.be/igmDy2No2Vs");
    for (const link of [guide, discovery, video]) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
    const contact = screen.getByRole("link", { name: "nmr-2026-11@dapp32.com" });
    expect(contact.getAttribute("href")).toBe("mailto:nmr-2026-11@dapp32.com");
    expect(contact.hasAttribute("target")).toBe(false);
    expect(contact.hasAttribute("aria-label")).toBe(false);
  });

  it("shows the new welcome even when the browser has a remembered credential", async () => {
    render(<Welcome hasCredentials loginStarted={false} />);
    expect(await screen.findByRole("dialog", { name: "Welcome" })).toBeTruthy();
  });

  it("does not interrupt credential entry started while storage is loading", async () => {
    let finishRead!: (snapshot: RememberedSigningCredentialSnapshot) => void;
    const store = {
      ...testWorkspacePorts().rememberedSigningCredentialStore,
      read: () => new Promise<RememberedSigningCredentialSnapshot>((resolve) => { finishRead = resolve; })
    };
    render(<Workspace runtimeConfig={{ nmrApiOrigin: "https://api.example.test" }}
      workspacePorts={{ rememberedSigningCredentialStore: store }} />);
    await waitFor(() => expect(finishRead).toBeDefined());
    fireEvent.change(screen.getByLabelText("Use a credential"), { target: { value: "draft" } });
    await act(async () => finishRead({ revision: 0, credentials: [] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("does not repeat a dismissed welcome when a credential is remembered", () => {
    localStorage.setItem(dismissedKey, "yes");
    render(<Welcome hasCredentials loginStarted={false} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("does not show while a credential is active", () => {
    render(<Welcome hasCredentials={false} loginStarted />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([false, true])("manual opening suppresses future automatic display with saved credentials: %s", async (hasCredentials) => {
    localStorage.setItem(dismissedKey, "yes");
    const { unmount } = render(<WelcomeDialog apiOrigin="https://api.example.test" manualOpen
      eligibility={{ hasCredentials, loginStarted: false }} onClose={() => {}} />);
    expect(await screen.findByRole("dialog", { name: "Welcome" })).toBeTruthy();
    expect(localStorage.getItem(manualKey)).toBe("yes");
    unmount();
    render(<Welcome hasCredentials={hasCredentials} loginStarted={false} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("suppresses recent displays and allows another after an hour", async () => {
    vi.spyOn(Date, "now").mockReturnValue(now);
    localStorage.setItem(key, String(now - 3_599_999));
    const { unmount } = render(<Welcome hasCredentials={false} loginStarted={false} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();
    localStorage.setItem(key, String(now - 3_600_000));
    render(<Welcome hasCredentials={false} loginStarted={false} />);
    expect(await screen.findByRole("dialog", { name: "Welcome" })).toBeTruthy();
  });
});
