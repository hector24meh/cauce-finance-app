"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { CheckCheck, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SEVERITY_CLASS, SEVERITY_ICON, type NotificationItem } from "@/components/layout/notification-popover";
import { NOTIFICATION_TYPE_LABEL } from "@/config/labels";
import { deleteReadNotificationsAction, markNotificationsReadAction, savePreferencesAction } from "@/features/notifications/actions";
import { cn } from "@/lib/utils";

type PrefType = keyof typeof NOTIFICATION_TYPE_LABEL;
const LEAD_TYPES: PrefType[] = ["UPCOMING_PAYMENT", "UPCOMING_INCOME", "CARD_DUE", "LOAN_PAYMENT", "LOW_BALANCE_PROJECTED"];

export function NotificationList({ items }: { items: (NotificationItem & { dateLabel: string })[] }) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) =>
    start(async () => { const r = await fn(); if (r.ok) toast.success(r.message ?? "Listo"); else toast.error(r.error); });
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="flex items-center justify-end gap-2 border-b px-4 py-2.5">
        <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => markNotificationsReadAction())}><CheckCheck /> Marcar todo como leído</Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => deleteReadNotificationsAction())}><Trash2 /> Borrar leídas</Button>
      </div>
      {items.length === 0 ? (
        <p className="px-4 py-12 text-center text-sm text-muted-foreground">No hay notificaciones.</p>
      ) : (
        <ul className="divide-y">
          {items.map((n) => {
            const Icon = SEVERITY_ICON[n.severity];
            return (
              <li key={n.id} className={cn("flex gap-3 px-4 py-3.5", !n.readAt && "bg-subtle")}>
                <Icon className={cn("mt-0.5 size-4 shrink-0", SEVERITY_CLASS[n.severity])} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{n.title}{!n.readAt && <span className="sr-only"> (sin leer)</span>}</p>
                  <p className="text-sm text-muted-foreground">{n.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{n.dateLabel}</p>
                </div>
                <div className="flex shrink-0 items-start gap-1">
                  {n.href && <Button asChild size="sm" variant="ghost"><Link href={n.href}>Ver</Link></Button>}
                  {!n.readAt && <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => markNotificationsReadAction([n.id]))}>Leída</Button>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function PreferencesForm({ initial }: { initial: { type: PrefType; enabled: boolean; leadDays: number }[] }) {
  const [prefs, setPrefs] = useState(initial);
  const [pending, start] = useTransition();
  const set = (type: PrefType, patch: Partial<{ enabled: boolean; leadDays: number }>) => setPrefs((p) => p.map((x) => (x.type === type ? { ...x, ...patch } : x)));
  return (
    <form
      className="space-y-1"
      onSubmit={(e) => { e.preventDefault(); start(async () => { const r = await savePreferencesAction(prefs); if (r.ok) toast.success(r.message); else toast.error(r.error); }); }}
    >
      <ul className="divide-y">
        {prefs.map((p) => (
          <li key={p.type} className="flex items-center gap-4 py-3">
            <Switch id={`pref-${p.type}`} checked={p.enabled} onCheckedChange={(c) => set(p.type, { enabled: c })} />
            <label htmlFor={`pref-${p.type}`} className="flex-1 text-sm">{NOTIFICATION_TYPE_LABEL[p.type]}</label>
            {LEAD_TYPES.includes(p.type) && (
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                <Input aria-label={`Días de anticipación para ${NOTIFICATION_TYPE_LABEL[p.type]}`} type="number" min={0} max={30} value={p.leadDays} disabled={!p.enabled} onChange={(e) => set(p.type, { leadDays: Math.min(Math.max(Number(e.target.value) || 0, 0), 30) })} className="h-7 w-16 text-right tabular" />
                días antes
              </span>
            )}
          </li>
        ))}
      </ul>
      <Button type="submit" disabled={pending} className="mt-3">{pending && <Loader2 className="animate-spin" />} Guardar preferencias</Button>
    </form>
  );
}
