import "server-only";
import type { NotificationType, Severity } from "@prisma/client";
import { db, type TxClient } from "@/lib/db";

export const NOTIFICATION_TYPES: NotificationType[] = [
  "UPCOMING_PAYMENT",
  "UPCOMING_INCOME",
  "BUDGET_EXCEEDED",
  "BUDGET_THRESHOLD",
  "CARD_DUE",
  "LOAN_PAYMENT",
  "GOAL_ACHIEVED",
  "UNUSUAL_EXPENSE",
  "LOW_BALANCE_PROJECTED",
];

export async function seedNotificationPreferences(userId: string, client: TxClient | typeof db = db): Promise<void> {
  await client.notificationPreference.createMany({
    data: NOTIFICATION_TYPES.map((type) => ({ userId, type, enabled: true, leadDays: 3 })),
    skipDuplicates: true,
  });
}

export async function getNotificationSummary(userId: string) {
  const [unread, latest] = await Promise.all([
    db.notification.count({ where: { userId, readAt: null } }),
    db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: { id: true, title: true, body: true, href: true, severity: true, readAt: true, createdAt: true },
    }),
  ]);
  return { unread, latest };
}

export async function markNotificationsRead(userId: string, ids?: string[]): Promise<void> {
  await db.notification.updateMany({
    where: { userId, readAt: null, ...(ids ? { id: { in: ids } } : {}) },
    data: { readAt: new Date() },
  });
}

export interface NewNotification {
  type: NotificationType;
  severity: Severity;
  title: string;
  body: string;
  href?: string;
  /** Clave idempotente: el mismo aviso no se crea dos veces. */
  dedupeKey: string;
}

/** Crea el aviso si el usuario tiene habilitado ese tipo y no existe ya (por dedupeKey). */
export async function createNotification(userId: string, n: NewNotification): Promise<boolean> {
  const pref = await db.notificationPreference.findUnique({ where: { userId_type: { userId, type: n.type } } });
  if (pref && !pref.enabled) return false;
  const res = await db.notification.createMany({ data: [{ userId, ...n }], skipDuplicates: true });
  return res.count > 0;
}

export async function savePreferences(userId: string, prefs: { type: NotificationType; enabled: boolean; leadDays: number }[]) {
  await db.$transaction(
    prefs.map((p) =>
      db.notificationPreference.upsert({
        where: { userId_type: { userId, type: p.type } },
        create: { userId, ...p },
        update: { enabled: p.enabled, leadDays: p.leadDays },
      }),
    ),
  );
}

export async function deleteReadNotifications(userId: string) {
  await db.notification.deleteMany({ where: { userId, readAt: { not: null } } });
}

export async function listNotifications(userId: string, onlyUnread: boolean, take = 100) {
  return db.notification.findMany({ where: { userId, ...(onlyUnread ? { readAt: null } : {}) }, orderBy: { createdAt: "desc" }, take });
}
