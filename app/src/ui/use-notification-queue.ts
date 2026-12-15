import { createContext, useCallback, useRef, useState } from "react";
import type { CardReference } from "./card-reference";
import { dismissNotification, enqueueNotification, type HelpContent, type Notification, type NotificationContent } from "./notification-queue";

export const ReferenceNotificationContext = createContext<(reference: CardReference) => void>(() => {
  throw new Error("Reference actions require the page notification controller.");
});

export const HelpNotificationContext = createContext<(help: HelpContent) => void>(() => {
  throw new Error("Help actions require the page notification controller.");
});

/** Each page owns one outcome queue, also used for reference inspection and help. */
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
  const showHelp = useCallback((help: HelpContent) => {
    report({ kind: "help", help: { ...help }, tone: "info" });
  }, [report]);
  return { queue, report, dismiss, showReference, showHelp };
}
