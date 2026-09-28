export type Notification = Readonly<{
  id: string;
  message: string;
  tone: "success" | "info" | "error";
}>;

const NOTIFICATION_TARGET_SIZE = 4;

export function enqueueNotification(
  queue: readonly Notification[],
  notification: Notification
): readonly Notification[] {
  if (queue.length < NOTIFICATION_TARGET_SIZE) {
    return [...queue, notification];
  }
  const oldestTransientIndex = queue.findIndex(({ tone }) => tone !== "error");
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
