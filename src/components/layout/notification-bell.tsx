import { getNotificationSummary } from "@/services/notification-service";
import { NotificationPopover } from "@/components/layout/notification-popover";

export async function NotificationBell({ userId }: { userId: string }) {
  const { unread, latest } = await getNotificationSummary(userId);
  return (
    <NotificationPopover
      unread={unread}
      items={latest.map((n) => ({ ...n, createdAt: n.createdAt.toISOString(), readAt: n.readAt?.toISOString() ?? null }))}
    />
  );
}
