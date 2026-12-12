import { createContext, useCallback, useRef, useState } from "react";
import type { CardReference } from "./card-reference";
import { dismissNotification, enqueueNotification, type Notification, type NotificationContent } from "./notification-queue";

export const ReferenceNotificationContext = createContext<(reference: CardReference) => void>(() => {
  throw new Error("Reference actions require the page notification controller.");
});

/** Each page owns one outcome queue; reference inspection uses that same host. */
export function useNotificationQueue() {
  const [queue, setQueue] = useState<readonly Notification[]>([]);
  const sequence = useRef(0);
  const report = useCallback((content: NotificationContent) => {
    const id = `notification:${++sequence.current}`;
    setQueue(current => enqueueNotification(current, { ...content, id }));
  }, []);
  const dismiss = useCallback((id: string) => {
    setQueue(current => dismissNotification(current, id));
  }, []);
  const showReference = useCallback((reference: CardReference) => {
    report({ kind: "reference", reference: { ...reference }, tone: "info" });
  }, [report]);
  return { queue, report, dismiss, showReference };
}
