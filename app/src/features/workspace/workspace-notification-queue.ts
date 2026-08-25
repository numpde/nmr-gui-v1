export type WorkspaceNotification = Readonly<{
  id: string;
  message: string;
  tone: "success" | "error";
}>;

const NOTIFICATION_TARGET_SIZE = 4;

export function enqueueWorkspaceNotification(
  queue: readonly WorkspaceNotification[],
  notification: WorkspaceNotification
): readonly WorkspaceNotification[] {
  if (queue.length < NOTIFICATION_TARGET_SIZE) {
    return [...queue, notification];
  }
  const oldestTransientIndex = queue.findIndex(({ tone }) => tone === "success");
  if (oldestTransientIndex < 0) {
    return [...queue, notification];
  }
  return [
    ...queue.slice(0, oldestTransientIndex),
    ...queue.slice(oldestTransientIndex + 1),
    notification
  ];
}

export function dismissWorkspaceNotification(
  queue: readonly WorkspaceNotification[],
  notificationId: string
): readonly WorkspaceNotification[] {
  const remaining = queue.filter(({ id }) => id !== notificationId);
  return remaining.length === queue.length ? queue : remaining;
}
