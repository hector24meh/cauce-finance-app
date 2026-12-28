import type { Metadata } from "next";
import Link from "next/link";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Section } from "@/components/shared/kpi";
import { PageHeader } from "@/components/shared/page-header";
import { NotificationList, PreferencesForm } from "@/components/notifications/notification-center";
import { getUserContext } from "@/lib/auth/context";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { listNotifications, NOTIFICATION_TYPES } from "@/services/notification-service";

export const metadata: Metadata = { title: "Notificaciones" };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ filtro?: string }> }) {
  const { user } = await getUserContext();
  const onlyUnread = (await searchParams).filtro === "sin-leer";
  const [items, prefs] = await Promise.all([listNotifications(user.id, onlyUnread), db.notificationPreference.findMany({ where: { userId: user.id } })]);
  const prefMap = new Map(prefs.map((p) => [p.type, p]));
  return (
    <>
      <PageHeader title="Notificaciones" description="Avisos de pagos, presupuestos, metas y riesgos de liquidez. Se generan a partir de tus datos." />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          <Tabs value={onlyUnread ? "unread" : "all"}>
            <TabsList>
              <TabsTrigger value="all" asChild><Link href="/notificaciones">Todas</Link></TabsTrigger>
              <TabsTrigger value="unread" asChild><Link href="/notificaciones?filtro=sin-leer">Sin leer</Link></TabsTrigger>
            </TabsList>
          </Tabs>
          <NotificationList
            items={items.map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.href, severity: n.severity, readAt: n.readAt?.toISOString() ?? null, createdAt: n.createdAt.toISOString(), dateLabel: formatDateTime(n.createdAt, user.timezone) }))}
          />
        </div>
        <Section title="Preferencias" description="Elige qué avisos recibir y con cuántos días de anticipación.">
          <PreferencesForm initial={NOTIFICATION_TYPES.map((t) => ({ type: t, enabled: prefMap.get(t)?.enabled ?? true, leadDays: prefMap.get(t)?.leadDays ?? 3 }))} />
        </Section>
      </div>
    </>
  );
}
