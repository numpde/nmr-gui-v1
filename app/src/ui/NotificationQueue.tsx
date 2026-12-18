/** Presents page notifications without altering operation recovery. */
import "./notification-queue.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { Notification } from "./notification-queue";
import { SymbolButton } from "./SymbolButton";
import { CopyValueButton } from "./CopyValueButton";
import { isPersistentNotification, notificationText } from "./notification-queue";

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
  const focusedInspectionIds = useRef<ReadonlySet<string>>(new Set());
  const helpTrigger = useRef<HTMLElement | null>(null);
  const [announcements, setAnnouncements] = useState<readonly Notification[]>([]);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [pageInactive, setPageInactive] = useState(isPageInactive);

  useLayoutEffect(() => {
    const added = queue.filter(item => (item.kind === "reference" || item.kind === "help") &&
      !focusedInspectionIds.current.has(item.id));
    focusedInspectionIds.current = new Set(queue.map(item => item.id));
    const newest = added.at(-1);
    if (newest === undefined) return;
    // The host ref must be attached before focus tracking classifies this control.
    const dismissButton = Array.from(host.current?.querySelectorAll<HTMLButtonElement>("button[data-notification-id]") ?? [])
      .find(button => button.dataset.notificationId === newest.id);
    const item = dismissButton?.parentElement;
    if (newest.kind === "help" && item !== null && item !== undefined) {
      const focused = document.activeElement;
      helpTrigger.current = focused instanceof HTMLElement && focused !== document.body && !host.current?.contains(focused)
        ? focused : previousFocus.current;
      // Start long help at its heading without moving the workspace beneath it.
      host.current!.scrollTop = item.offsetTop;
      item.focus({ preventScroll: true });
    } else {
      item?.querySelector<HTMLButtonElement>(".copy-value-button")?.focus();
    }
  }, [queue]);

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
  function restoreRemovedFocus(id: string, focused: HTMLElement, returnToTrigger: boolean): void {
    const controls = Array.from(host.current?.querySelectorAll<HTMLButtonElement>("button[data-notification-id]") ?? []);
    const index = controls.findIndex(control => control.dataset.notificationId === id);
    const neighbors = [controls[index + 1], controls[index - 1]];
    const returnTarget = returnToTrigger ? helpTrigger.current : previousFocus.current;
    window.requestAnimationFrame(() => {
      // StrictMode can replay cleanup without removal; also respect intervening user focus.
      if (focused.isConnected || document.activeElement !== document.body) return;
      if (returnToTrigger && canRestoreFocus(returnTarget)) {
        returnTarget.focus({ preventScroll: true });
        return;
      }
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
          ? <span key={polite.map(item => item.id).join(",")}>{polite.map(notificationText).join(" ")}</span>
          : null}</span>
      <span
        className="workspace-notification-announcer"
        aria-label="Urgent notification announcements"
        aria-live="assertive"
        aria-atomic="true"
      >{errors.length > 0
          ? <span key={errors.map(item => item.id).join(",")}>{errors.map(notificationText).join(" ")}</span>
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
  onFocusedRemoval: (id: string, focused: HTMLElement, returnToTrigger: boolean) => void;
}>) {
  const itemRef = useRef<HTMLDivElement>(null);
  const focusedRemovalRef = useRef(onFocusedRemoval);
  focusedRemovalRef.current = onFocusedRemoval;
  useLayoutEffect(() => {
    const item = itemRef.current;
    return () => {
      // Chromium blurs during removal while the node is still connected; capture ownership first.
      const focused = document.activeElement;
      if (item !== null && focused instanceof HTMLElement && item.contains(focused)) {
        focusedRemovalRef.current(notification.id, focused, notification.kind === "help");
      }
    };
  }, []);
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const remainingDuration = useRef(NOTIFICATION_DURATION_MS);
  const timerStartedAt = useRef<number | null>(null);
  const dismissRef = useRef(dismiss);
  const paused = hovered || focusWithin || pageInactive;
  const persistent = isPersistentNotification(notification);
  const title = notification.kind === "reference" ? notification.reference.label
    : notification.kind === "help" ? notification.help.title : undefined;
  dismissRef.current = dismiss;

  useEffect(() => {
    if (persistent || paused) return;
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
  }, [notification.id, persistent, paused]);

  return (
    <div
      ref={itemRef}
      className="workspace-notification"
      data-tone={notification.tone}
      data-kind={notification.kind ?? "message"}
      role={title === undefined ? undefined : "group"}
      aria-label={title}
      tabIndex={notification.kind === "help" ? -1 : undefined}
      onKeyDown={event => {
        if (notification.kind !== "help" || event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        dismiss(notification.id);
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocusWithin(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setFocusWithin(false);
        }
      }}
    >
      {notification.kind === "reference" ? <>
        <strong>{notification.reference.label}</strong>
        <code className="workspace-notification-reference" aria-label={notification.reference.value}>
          {notification.reference.value}
        </code>
        <CopyValueButton value={notification.reference.value} label={notification.reference.label} />
      </> : notification.kind === "help" ? <>
        <strong>{notification.help.title}</strong>
        <p className="workspace-notification-help">{notification.help.description}</p>
        {notification.help.href === undefined ? null : <a
          className="workspace-notification-help-link"
          href={notification.help.href}
          target="_blank"
          rel="noopener noreferrer"
          title="Opens in a new tab"
        >Open website</a>}
      </> : <span>{notification.message}</span>}
      <SymbolButton
        label={`Dismiss notification: ${notification.kind === "help" ? notification.help.title : notificationText(notification)}`}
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
