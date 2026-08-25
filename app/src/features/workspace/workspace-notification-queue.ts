export type WorkspaceOutcomeReporting = "notifications" | "inline";

export type WorkspaceNotification = Readonly<{
  id: string;
  topic: string;
  message: string;
  tone: "success" | "error";
}>;

const MAX_WORKSPACE_NOTIFICATIONS = 4;

export function enqueueWorkspaceNotification(
  queue: readonly WorkspaceNotification[],
  notification: WorkspaceNotification
): readonly WorkspaceNotification[] {
  const existingIndex = queue.findIndex(
    ({ topic }) => topic === notification.topic
  );
  if (existingIndex === 0) {
    return [notification, ...queue.slice(1)];
  }
  if (existingIndex > 0) {
    return [
      ...queue.slice(0, existingIndex),
      ...queue.slice(existingIndex + 1),
      notification
    ];
  }
  return queue.length < MAX_WORKSPACE_NOTIFICATIONS
    ? [...queue, notification]
    : [queue[0]!, ...queue.slice(2), notification];
}

export function dismissWorkspaceNotification(
  queue: readonly WorkspaceNotification[],
  notificationId: string
): readonly WorkspaceNotification[] {
  return queue[0]?.id === notificationId ? queue.slice(1) : queue;
}
