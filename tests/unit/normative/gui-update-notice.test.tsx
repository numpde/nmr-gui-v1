// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GuiUpdateProvider, useGuiUpdateNotice } from "../../../src/ui/GuiUpdateNotice";
import { NotificationQueue } from "../../../src/ui/NotificationQueue";
import { guiUpdateNoticeWasShown, showGuiUpdateNoticeOnce } from "../../../src/ui/gui-update-session";

const loaded = { nmrApiOrigin: "https://api.example.test", sourceCommit: "a".repeat(40) };
const user = { apiOrigin: loaded.nmrApiOrigin, principalRef: "user:alice" };
let current: unknown;
let fetchConfig: ReturnType<typeof vi.fn>;
const sessionCookies = new Map<string, string>();
const sessionCookieStore = {
  get: async (name: string) => {
    const value = sessionCookies.get(name);
    return value === undefined ? null : { value };
  },
  set: async ({ name, value }: { name: string; value: string }) => { sessionCookies.set(name, value); }
};
function clearSessionCookies() {
  sessionCookies.clear();
}

function Page({ principalRef = user.principalRef }: { principalRef?: string | null }) {
  const notice = useGuiUpdateNotice(principalRef === null ? null : { ...user, principalRef });
  return <><textarea aria-label="Unsaved description" defaultValue="Keep this draft" />
    <NotificationQueue queue={notice.queue} dismiss={notice.dismiss} restorePageFocus={() => {}} />
  </>;
}
function mount(principalRef: string | null = user.principalRef, sourceCommit: string | null = loaded.sourceCommit) {
  return render(<StrictMode><GuiUpdateProvider runtimeConfig={{ ...loaded, sourceCommit }}>
    <Page principalRef={principalRef} />
  </GuiUpdateProvider></StrictMode>);
}
async function settle() { await act(async () => {}); }
async function check() { fireEvent(window, new Event("focus")); await settle(); }
function notifications() { return screen.queryByRole("region", { name: "Notifications" }); }

beforeEach(() => {
  vi.useFakeTimers();
  clearSessionCookies();
  vi.stubGlobal("cookieStore", sessionCookieStore);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  current = loaded;
  fetchConfig = vi.fn(async () => new Response(JSON.stringify(current), { headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetchConfig);
  let pending = Promise.resolve();
  vi.stubGlobal("navigator", { locks: {
    request: (_name: string, _options: unknown, claim: () => unknown) => {
      const next = pending.then(claim);
      pending = next.then(() => undefined);
      return next;
    }
  } });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("GUI deployment notice", () => {
  it("leaves the current deployment silent and does not notify without a user or an admitted build", async () => {
    const page = mount(); await settle();
    expect(notifications()).toBeNull();
    expect(fetchConfig).toHaveBeenCalledWith("/runtime-config.json", expect.objectContaining({ cache: "no-store" }));
    page.unmount(); fetchConfig.mockClear();
    mount(null); await settle(); expect(fetchConfig).not.toHaveBeenCalled();
    cleanup(); mount(user.principalRef, null); await settle(); expect(fetchConfig).not.toHaveBeenCalled();
  });
  it("shows one info toast for a change, preserves edits, and does not repeat after later changes", async () => {
    mount(); await settle();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Unsaved work" } });
    current = { ...loaded, sourceCommit: "b".repeat(40) }; await check();
    expect(notifications()?.textContent).toContain("Reload when convenient");
    expect(screen.getByLabelText("Notification announcements").textContent).toContain("GUI");
    expect(screen.getByLabelText("Urgent notification announcements").textContent).toBe("");
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Unsaved work");
    fireEvent.click(screen.getByRole("button", { name: /Dismiss notification/ }));
    current = { ...loaded, sourceCommit: "c".repeat(40) }; await check();
    fireEvent(window, new Event("online")); await settle();
    expect(notifications()).toBeNull();
  });
  it("shares the allowance across remounts and page changes for the same user", async () => {
    current = { ...loaded, sourceCommit: "b".repeat(40) };
    mount(); await settle(); expect(notifications()).not.toBeNull();
    cleanup(); current = { ...loaded, sourceCommit: "c".repeat(40) };
    mount(); await settle(); expect(notifications()).toBeNull();
  });
  it("keeps users independent without resetting the first user's allowance on switching", async () => {
    current = { ...loaded, sourceCommit: "b".repeat(40) };
    mount(); await settle(); expect(notifications()).not.toBeNull(); cleanup();
    mount("user:bob"); await settle(); expect(notifications()).not.toBeNull(); cleanup();
    mount(); await settle(); expect(notifications()).toBeNull();
  });
  it("does not resurrect a previous session notice when switching users in place", async () => {
    current = { ...loaded, sourceCommit: "b".repeat(40) };
    const view = mount(); await settle(); expect(notifications()).not.toBeNull();
    view.rerender(<StrictMode><GuiUpdateProvider runtimeConfig={loaded}><Page principalRef={null} /></GuiUpdateProvider></StrictMode>);
    await settle(); expect(notifications()).toBeNull();
    view.rerender(<StrictMode><GuiUpdateProvider runtimeConfig={loaded}><Page /></GuiUpdateProvider></StrictMode>);
    await settle(); expect(notifications()).toBeNull();
  });
  it("allows only one toast when two pages detect the same change concurrently", async () => {
    current = { ...loaded, sourceCommit: "b".repeat(40) };
    mount(); mount(); await settle();
    expect(screen.getAllByRole("region", { name: "Notifications" })).toHaveLength(1);
  });
  it("gives the same user independent allowances for different APIs", async () => {
    const signal = new AbortController().signal;
    const show = vi.fn();
    await showGuiUpdateNoticeOnce(user, signal, () => true, show);
    const otherApi = { ...user, apiOrigin: "https://other.example.test" };
    expect(await guiUpdateNoticeWasShown(user)).toBe(true);
    expect(await guiUpdateNoticeWasShown(otherApi)).toBe(false);
    await showGuiUpdateNoticeOnce(otherApi, signal, () => true, show);
    expect(show).toHaveBeenCalledTimes(2);
  });
  it("makes a fresh session eligible again", async () => {
    current = { ...loaded, sourceCommit: "b".repeat(40) };
    mount(); await settle(); cleanup(); clearSessionCookies();
    mount(); await settle(); expect(notifications()).not.toBeNull();
  });
  it("does not show a notice when the browser discards the session cookie write", async () => {
    const write = vi.spyOn(sessionCookieStore, "set").mockResolvedValue(undefined);
    current = { ...loaded, sourceCommit: "b".repeat(40) };
    mount(); await settle(); expect(notifications()).toBeNull();
    write.mockRestore();
    await check(); expect(notifications()).not.toBeNull();
  });
  it("does not consume the allowance if interrupted during the shared cookie read", async () => {
    let resolve!: (cookie: null) => void;
    vi.spyOn(sessionCookieStore, "get").mockImplementationOnce(() =>
      new Promise(done => { resolve = done; })
    );
    const write = vi.spyOn(sessionCookieStore, "set");
    const lifetime = new AbortController();
    const show = vi.fn();
    const claim = showGuiUpdateNoticeOnce(user, lifetime.signal, () => true, show);
    await settle();
    lifetime.abort(); resolve(null); await claim;
    expect(write).not.toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });
  it.each([null, {}, { ...loaded, sourceCommit: "short" }, { ...loaded, nmrApiOrigin: "bad" }])(
    "does not consume the allowance for an invalid signal %j", async signal => {
      current = signal; mount(); await settle(); expect(notifications()).toBeNull();
      current = { ...loaded, sourceCommit: "b".repeat(40) }; await check(); expect(notifications()).not.toBeNull();
    }
  );
  it("silently retries unavailable checks, including HTTP failures", async () => {
    fetchConfig.mockRejectedValueOnce(new TypeError("offline"));
    mount(); await settle(); expect(notifications()).toBeNull();
    fetchConfig.mockResolvedValueOnce(new Response("Unavailable", { status: 503 }));
    await check(); expect(notifications()).toBeNull();
    current = { ...loaded, sourceCommit: "b".repeat(40) }; await check(); expect(notifications()).not.toBeNull();
  });
  it("treats a rollback as a change without claiming that it is newer", async () => {
    current = { ...loaded, sourceCommit: "0".repeat(40) }; mount(); await settle();
    expect(notifications()?.textContent).toContain("changed");
    expect(notifications()?.textContent).not.toMatch(/newer|latest/i);
  });
  it("notifies an active user without requiring a focus or navigation event", async () => {
    mount(); await settle();
    current = { ...loaded, sourceCommit: "b".repeat(40) };
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    expect(screen.getByLabelText("Notification announcements").textContent).toContain("GUI");
  });
  it("detects deployment configuration changes too", async () => {
    current = { ...loaded, nmrApiOrigin: "https://other.example.test" }; mount(); await settle();
    expect(notifications()).not.toBeNull();
  });
  it("waits while hidden and checks when the user returns", async () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    current = { ...loaded, sourceCommit: "b".repeat(40) }; mount(); await settle();
    expect(fetchConfig).not.toHaveBeenCalled();
    visibility.mockReturnValue("visible"); fireEvent(document, new Event("visibilitychange")); await settle();
    expect(notifications()).not.toBeNull();
  });
  it("does not consume the allowance if the page hides before the response arrives", async () => {
    let resolve!: (response: Response) => void;
    fetchConfig.mockImplementationOnce(() => new Promise<Response>(done => { resolve = done; }));
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    render(<GuiUpdateProvider runtimeConfig={loaded}><Page /></GuiUpdateProvider>);
    await settle();
    visibility.mockReturnValue("hidden"); fireEvent(document, new Event("visibilitychange"));
    current = { ...loaded, sourceCommit: "b".repeat(40) };
    resolve(new Response(JSON.stringify(current), { headers: { "Content-Type": "application/json" } })); await settle();
    expect(notifications()).toBeNull();
    visibility.mockReturnValue("visible"); fireEvent(document, new Event("visibilitychange")); await settle();
    expect(notifications()).not.toBeNull();
  });
  it("coalesces overlapping triggers and ignores an interrupted check", async () => {
    let resolve!: (response: Response) => void;
    fetchConfig.mockImplementation(() => new Promise<Response>(done => { resolve = done; }));
    const page = render(<GuiUpdateProvider runtimeConfig={loaded}><Page /></GuiUpdateProvider>);
    await check(); fireEvent(window, new Event("online")); await settle();
    expect(fetchConfig).toHaveBeenCalledOnce();
    const request = fetchConfig.mock.calls[0]![1] as RequestInit;
    page.unmount(); expect(request.signal?.aborted).toBe(true);
    resolve(new Response(JSON.stringify({ ...loaded, sourceCommit: "b".repeat(40) }), { headers: { "Content-Type": "application/json" } })); await settle();
    mount(); await settle(); expect(notifications()).toBeNull();
    resolve(new Response(JSON.stringify({ ...loaded, sourceCommit: "b".repeat(40) }), { headers: { "Content-Type": "application/json" } })); await settle();
    expect(notifications()).not.toBeNull();
  });
});
