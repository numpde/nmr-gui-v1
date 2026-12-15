import type { CardReference } from "./card-reference";

export type HelpContent = Readonly<{
  title: string;
  description: string;
  href?: string | undefined;
}>;

export type NotificationContent =
  | Readonly<{ kind?: "message"; message: string; tone: "success" | "info" | "error" }>
  | Readonly<{ kind: "reference"; reference: CardReference; tone: "info" }>
  | Readonly<{ kind: "help"; help: HelpContent; tone: "info" }>;

export type Notification = NotificationContent & Readonly<{ id: string }>;

export function notificationText(notification: NotificationContent): string {
  if (notification.kind === "reference") return `${notification.reference.label}: ${notification.reference.value}`;
  if (notification.kind === "help") return `${notification.help.title}: ${notification.help.description}`;
  return notification.message;
}

/** Requested help and failures remain available until deliberately dismissed. */
export function isPersistentNotification(notification: NotificationContent): boolean {
  return notification.kind === "help" || notification.tone === "error";
}

const NOTIFICATION_TARGET_SIZE = 4;

export function enqueueNotification(
  queue: readonly Notification[],
  notification: Notification
): readonly Notification[] {
  if (notification.kind === "help") {
    queue = queue.filter(item => item.kind !== "help");
  } else if (notification.kind === "reference") {
    queue = queue.filter(item => item.kind !== "reference" ||
      item.reference.value !== notification.reference.value ||
      item.reference.label !== notification.reference.label);
  }
  if (queue.length < NOTIFICATION_TARGET_SIZE) {
    return [...queue, notification];
  }
  const oldestTransientIndex = queue.findIndex(item => !isPersistentNotification(item));
  if (oldestTransientIndex < 0) {
    return [...queue, notification];
  }
  return [
    ...queue.slice(0, oldestTransientIndex),
    ...queue.slice(oldestTransientIndex + 1),
    notification
  ];
}

export function dismissNotification(
  queue: readonly Notification[],
  notificationId: string
): readonly Notification[] {
  const remaining = queue.filter(({ id }) => id !== notificationId);
  return remaining.length === queue.length ? queue : remaining;
}
