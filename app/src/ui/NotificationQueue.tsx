/** Presents accepted outcomes; notification lifetime and focus do not alter operation recovery. */
import "./notification-queue.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { Notification } from "./notification-queue";
import { SymbolButton } from "./SymbolButton";

const NOTIFICATION_DURATION_MS = 7_000;
type NotificationPlacement = "top-right" | "bottom-right";
const NOTIFICATION_PLACEMENT: NotificationPlacement = "bottom-right";

function isPageInactive(): boolean {
  return document.visibilityState !== "visible" || !document.hasFocus();
}

export function NotificationQueue({
  queue,
  dismiss,
  restorePageFocus
}: Readonly<{
  queue: readonly Notification[];
  dismiss: (notificationId: string) => void;
  restorePageFocus: () => void;
}>) {
  const host = useRef<HTMLElement>(null);
  const previousNotificationIds = useRef<ReadonlySet<string>>(new Set());
  const [announcements, setAnnouncements] = useState<readonly Notification[]>([]);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [pageInactive, setPageInactive] = useState(isPageInactive);

  useEffect(() => {
    const updatePageActivity = () => {
      setPageInactive(isPageInactive());
    };
    document.addEventListener("visibilitychange", updatePageActivity);
    window.addEventListener("focus", updatePageActivity);
    window.addEventListener("blur", updatePageActivity);
    updatePageActivity();
    return () => {
      document.removeEventListener("visibilitychange", updatePageActivity);
      window.removeEventListener("focus", updatePageActivity);
      window.removeEventListener("blur", updatePageActivity);
    };
  }, []);

  useEffect(() => {
    const previousIds = previousNotificationIds.current;
    const newlyAdded = queue.filter(
      ({ id }) => !previousIds.has(id)
    );
    previousNotificationIds.current = new Set(queue.map(({ id }) => id));
    // Keep the live-region content on dismissal so surviving messages are not announced again.
    if (newlyAdded.length > 0) setAnnouncements(newlyAdded);
  }, [queue]);

  useEffect(() => {
    function trackFocus() {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused !== document.body && !host.current?.contains(focused)) {
        previousFocus.current = focused;
      }
    }
    trackFocus();
    document.addEventListener("focusin", trackFocus);
    return () => document.removeEventListener("focusin", trackFocus);
  }, []);

  /** Called before a focused toast is removed, for either dismissal or queue eviction. */
  function restoreRemovedFocus(control: HTMLButtonElement): void {
    const controls = Array.from(host.current?.querySelectorAll<HTMLButtonElement>("button[data-notification-id]") ?? []);
    const index = controls.indexOf(control);
    const neighbors = [controls[index + 1], controls[index - 1]];
    const returnTarget = previousFocus.current;
    window.requestAnimationFrame(() => {
      // StrictMode can replay cleanup without removal; also respect intervening user focus.
      if (control.isConnected || document.activeElement !== document.body) return;
      const neighbor = neighbors.find(candidate => candidate?.isConnected)
        ?? host.current?.querySelector<HTMLButtonElement>("button[data-notification-id]");
      if (neighbor !== undefined && neighbor !== null) neighbor.focus();
      else if (canRestoreFocus(returnTarget)) returnTarget.focus();
      else restorePageFocus();
    });
  }

  const polite = announcements.filter(item => item.tone !== "error");
  const errors = announcements.filter(item => item.tone === "error");

  return (
    <>
      <span
        className="workspace-notification-announcer"
        aria-label="Notification announcements"
        aria-live="polite"
        aria-atomic="true"
      >{polite.length > 0
          ? <span key={polite.map(item => item.id).join(",")}>{polite.map(item => item.message).join(" ")}</span>
          : null}</span>
      <span
        className="workspace-notification-announcer"
        aria-label="Urgent notification announcements"
        aria-live="assertive"
        aria-atomic="true"
      >{errors.length > 0
          ? <span key={errors.map(item => item.id).join(",")}>{errors.map(item => item.message).join(" ")}</span>
          : null}</span>
      {queue.length === 0 ? null : (
        <section
          ref={host}
          className="workspace-notification-host"
          data-placement={NOTIFICATION_PLACEMENT}
          aria-label="Notifications"
        >
          {queue.map((notification) => (
            <NotificationItem
              key={notification.id}
              notification={notification}
              pageInactive={pageInactive}
              dismiss={dismiss}
              onFocusedRemoval={restoreRemovedFocus}
            />
          ))}
        </section>
      )}
    </>
  );
}

function NotificationItem({
  notification,
  pageInactive,
  dismiss,
  onFocusedRemoval
}: Readonly<{
  notification: Notification;
  pageInactive: boolean;
  dismiss: (notificationId: string) => void;
  onFocusedRemoval: (control: HTMLButtonElement) => void;
}>) {
  const controlRef = useRef<HTMLButtonElement>(null);
  const focusedRemovalRef = useRef(onFocusedRemoval);
  focusedRemovalRef.current = onFocusedRemoval;
  useLayoutEffect(() => {
    const control = controlRef.current;
    return () => {
      // Chromium blurs during removal while the node is still connected; capture ownership first.
      if (control !== null && document.activeElement === control) focusedRemovalRef.current(control);
    };
  }, []);
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const remainingDuration = useRef(NOTIFICATION_DURATION_MS);
  const timerStartedAt = useRef<number | null>(null);
  const dismissRef = useRef(dismiss);
  const paused = hovered || focusWithin || pageInactive;
  dismissRef.current = dismiss;

  useEffect(() => {
    if (notification.tone === "error" || paused) return;
    timerStartedAt.current = Date.now();
    const timeout = window.setTimeout(
      () => dismissRef.current(notification.id),
      remainingDuration.current
    );
    return () => {
      window.clearTimeout(timeout);
      if (timerStartedAt.current !== null) {
        remainingDuration.current = Math.max(
          0,
          remainingDuration.current - (Date.now() - timerStartedAt.current)
        );
        timerStartedAt.current = null;
      }
    };
  }, [notification.id, notification.tone, paused]);

  return (
    <div
      className="workspace-notification"
      data-tone={notification.tone}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocusWithin(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocusWithin(false);
        }
      }}
    >
      <span>{notification.message}</span>
      <SymbolButton
        ref={controlRef}
        label={`Dismiss notification: ${notification.message}`}
        tooltip="Dismiss notification"
        symbol="×"
        busy={false}
        disabled={false}
        data-notification-id={notification.id}
        onClick={() => dismiss(notification.id)}
      />
    </div>
  );
}

function canRestoreFocus(element: HTMLElement | null): element is HTMLElement {
  if (element === null || !element.isConnected || element.matches(":disabled") || element.closest("[hidden], [inert]")) return false;
  for (let parent: HTMLElement | null = element; parent !== null; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}
