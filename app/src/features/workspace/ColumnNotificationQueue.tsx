import { useEffect, useRef, useState } from "react";

import type { WorkspaceNotification } from "./workspace-notification-queue";

const NOTIFICATION_DURATION_MS = 7_000;

export function ColumnNotificationQueue({
  queue,
  dismiss
}: Readonly<{
  queue: readonly WorkspaceNotification[];
  dismiss: (notificationId: string) => void;
}>) {
  const notification = queue[0];
  const dismissRef = useRef(dismiss);
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const [documentHidden, setDocumentHidden] = useState(
    () => document.visibilityState !== "visible"
  );
  const paused = hovered || focusWithin || documentHidden;
  dismissRef.current = dismiss;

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
    if (notification !== undefined) return;
    setHovered(false);
    setFocusWithin(false);
  }, [notification]);

  useEffect(() => {
    if (
      notification === undefined ||
      notification.tone === "error" ||
      paused
    ) return;
    const timeout = window.setTimeout(
      () => dismissRef.current(notification.id),
      NOTIFICATION_DURATION_MS
    );
    return () => window.clearTimeout(timeout);
  }, [notification, paused]);

  return (
    <>
      <span
        id="column-notification-announcer"
        className="column-workspace__state-label"
        role="status"
        aria-atomic="true"
      >{notification?.message ?? ""}</span>
      {notification === undefined ? null : (
        <section
          className="column-notification-host"
          aria-label="Notifications"
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={() => setFocusWithin(true)}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setFocusWithin(false);
            }
          }}
        >
          <div
            className="column-notification"
            data-tone={notification.tone}
          >
            <span>{notification.message}</span>
            <button
              className="column-workspace__symbol-action"
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismiss(notification.id)}
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        </section>
      )}
    </>
  );
}
