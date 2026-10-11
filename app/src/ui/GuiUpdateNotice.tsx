import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { validateRuntimeConfig, type RuntimeConfig } from "../config/runtime-config";
import type { Notification } from "./notification-queue";
import { guiUpdateNoticeWasShown, showGuiUpdateNoticeOnce, type GuiUpdateUser } from "./gui-update-session";

const GuiRuntimeConfig = createContext<RuntimeConfig | undefined>(undefined);
const UPDATE_CHECK_INTERVAL_MS = 60_000;
const UPDATE_NOTICE: Notification = {
  id: "gui-update",
  message: "The GUI has changed. Reload when convenient.",
  tone: "info"
};

export function GuiUpdateProvider({ runtimeConfig, children }: Readonly<{
  runtimeConfig: RuntimeConfig;
  children: ReactNode;
}>) {
  return <GuiRuntimeConfig.Provider value={runtimeConfig}>{children}</GuiRuntimeConfig.Provider>;
}

export function useGuiUpdateNotice(user: GuiUpdateUser | null) {
  const loaded = useContext(GuiRuntimeConfig);
  const [notice, setNotice] = useState<Readonly<{ userKey: string; notification: Notification }> | null>(null);
  const apiOrigin = user?.apiOrigin;
  const principalRef = user?.principalRef;
  const userKey = JSON.stringify([apiOrigin, principalRef]);
  useEffect(() => {
    setNotice(null);
    if (loaded?.sourceCommit == null || apiOrigin === undefined || principalRef === undefined) return;
    const baseline = loaded;
    const scope = { apiOrigin, principalRef };
    const lifetime = new AbortController();
    let inFlight = false;
    let notified = false;
    const eligible = () => !lifetime.signal.aborted && document.visibilityState === "visible";

    async function check() {
      if (!eligible() || inFlight || notified) return;
      inFlight = true;
      try {
        if (await guiUpdateNoticeWasShown(scope)) return;
        if (!eligible()) return;
        const response = await fetch("/runtime-config.json", {
          cache: "no-store",
          credentials: "omit",
          signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)])
        });
        if (!response.ok || !response.headers.get("content-type")?.startsWith("application/json")) return;
        const current = validateRuntimeConfig(await response.json());
        if (current.sourceCommit === null ||
            (current.sourceCommit === baseline.sourceCommit && current.nmrApiOrigin === baseline.nmrApiOrigin)) return;
        await showGuiUpdateNoticeOnce(scope, lifetime.signal, eligible, () => {
          notified = true;
          setNotice({ userKey, notification: UPDATE_NOTICE });
        });
      } catch {
        // An unavailable check proves no update. Retry later without consuming the allowance.
      } finally {
        inFlight = false;
      }
    }

    void check();
    const trigger = () => { void check(); };
    const interval = window.setInterval(trigger, UPDATE_CHECK_INTERVAL_MS);
    window.addEventListener("focus", trigger);
    window.addEventListener("online", trigger);
    document.addEventListener("visibilitychange", trigger);
    return () => {
      lifetime.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", trigger);
      window.removeEventListener("online", trigger);
      document.removeEventListener("visibilitychange", trigger);
    };
  }, [loaded, apiOrigin, principalRef, userKey]);

  return {
    queue: notice?.userKey === userKey ? [notice.notification] : [],
    dismiss: () => setNotice(null)
  };
}
