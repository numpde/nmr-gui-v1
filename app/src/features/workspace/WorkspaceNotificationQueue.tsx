import "./notification-queue.css";
import { useEffect, useRef, useState } from "react";

import type { WorkspaceNotification } from "./workspace-notification-queue";
import { SymbolButton } from "../../ui/SymbolButton";

const NOTIFICATION_DURATION_MS = 7_000;
type NotificationPlacement = "top-right" | "bottom-right";
const NOTIFICATION_PLACEMENT: NotificationPlacement = "bottom-right";

export function WorkspaceNotificationQueue({
  queue,
  dismiss
}: Readonly<{
  queue: readonly WorkspaceNotification[];
  dismiss: (notificationId: string) => void;
}>) {
  const host = useRef<HTMLElement>(null);
  const previousNotificationIds = useRef<ReadonlySet<string>>(new Set());
  const [announcement, setAnnouncement] = useState<WorkspaceNotification | null>(
    null
  );
  const [documentHidden, setDocumentHidden] = useState(
    () => document.visibilityState !== "visible"
  );

  useEffect(() => {
    const updateDocumentVisibility = () => {
      setDocumentHidden(document.visibilityState !== "visible");
    };
    document.addEventListener("visibilitychange", updateDocumentVisibility);
    return () => document.removeEventListener(
      "visibilitychange",
      updateDocumentVisibility
    );
  }, []);

  useEffect(() => {
    const previousIds = previousNotificationIds.current;
    const newlyAdded = [...queue].reverse().find(
      ({ id }) => !previousIds.has(id)
    );
    previousNotificationIds.current = new Set(queue.map(({ id }) => id));
    if (newlyAdded !== undefined) setAnnouncement(newlyAdded);
  }, [queue]);

  function dismissAndRestoreFocus(notificationId: string): void {
    const dismissedIndex = queue.findIndex(({ id }) => id === notificationId);
    const focusTarget = queue[dismissedIndex + 1] ?? queue[dismissedIndex - 1];
    dismiss(notificationId);
    if (focusTarget === undefined) return;
    window.requestAnimationFrame(() => {
      const buttons = host.current?.querySelectorAll<HTMLButtonElement>(
        "button[data-notification-id]"
      );
      Array.from(buttons ?? []).find(
        ({ dataset }) => dataset.notificationId === focusTarget.id
      )?.focus();
    });
  }

  return (
    <>
      <span
        className="workspace-notification-announcer"
        aria-label="Notification announcements"
        aria-live="polite"
        aria-atomic="true"
      >{announcement?.tone === "success"
          ? <span key={announcement.id}>{announcement.message}</span>
          : null}</span>
      <span
        className="workspace-notification-announcer"
        aria-label="Urgent notification announcements"
        aria-live="assertive"
        aria-atomic="true"
      >{announcement?.tone === "error"
          ? <span key={announcement.id}>{announcement.message}</span>
          : null}</span>
      {queue.length === 0 ? null : (
        <section
          ref={host}
          className="workspace-notification-host"
          data-placement={NOTIFICATION_PLACEMENT}
          aria-label="Notifications"
        >
          {queue.map((notification) => (
            <WorkspaceNotificationItem
              key={notification.id}
              notification={notification}
              documentHidden={documentHidden}
              dismiss={dismiss}
              dismissFromControl={dismissAndRestoreFocus}
            />
          ))}
        </section>
      )}
    </>
  );
}

function WorkspaceNotificationItem({
  notification,
  documentHidden,
  dismiss,
  dismissFromControl
}: Readonly<{
  notification: WorkspaceNotification;
  documentHidden: boolean;
  dismiss: (notificationId: string) => void;
  dismissFromControl: (notificationId: string) => void;
}>) {
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const remainingDuration = useRef(NOTIFICATION_DURATION_MS);
  const timerStartedAt = useRef<number | null>(null);
  const dismissRef = useRef(dismiss);
  const paused = hovered || focusWithin || documentHidden;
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
        label={`Dismiss notification: ${notification.message}`}
        tooltip="Dismiss notification"
        symbol="×"
        busy={false}
        disabled={false}
        data-notification-id={notification.id}
        onClick={() => dismissFromControl(notification.id)}
      />
    </div>
  );
}
