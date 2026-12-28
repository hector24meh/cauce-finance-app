"use client";

import Link from "next/link";
import { useTransition } from "react";
import { AlertTriangle, Bell, CircleAlert, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { markNotificationsReadAction } from "@/features/notifications/actions";
import { cn } from "@/lib/utils";

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  href: string | null;
  severity: "INFO" | "WARNING" | "CRITICAL";
  readAt: string | null;
  createdAt: string;
}

export const SEVERITY_ICON = { INFO: Info, WARNING: AlertTriangle, CRITICAL: CircleAlert } as const;
export const SEVERITY_CLASS = { INFO: "text-muted-foreground", WARNING: "text-warning", CRITICAL: "text-negative" } as const;

export function NotificationPopover({ unread, items }: { unread: number; items: NotificationItem[] }) {
  const [pending, start] = useTransition();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Notificaciones${unread ? `, ${unread} sin leer` : ""}`} className="relative">
          <Bell />
          {unread > 0 && (
            <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-negative px-1 text-[10px] leading-4 font-semibold text-white tabular">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[360px] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-sm font-medium">Notificaciones</p>
          {unread > 0 && (
            <button
              type="button"
              disabled={pending}
              onClick={() => start(async () => void (await markNotificationsReadAction()))}
              className="text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
            >
              Marcar todo como leído
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">Sin notificaciones por ahora.</p>
        ) : (
          <ul className="max-h-[380px] divide-y overflow-y-auto">
            {items.map((n) => {
              const Icon = SEVERITY_ICON[n.severity];
              const content = (
                <div className={cn("flex gap-3 px-4 py-3", !n.readAt && "bg-subtle")}>
                  <Icon className={cn("mt-0.5 size-4 shrink-0", SEVERITY_CLASS[n.severity])} aria-hidden />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium">{n.title}</p>
                    <p className="text-xs text-muted-foreground">{n.body}</p>
                  </div>
                </div>
              );
              return <li key={n.id}>{n.href ? <Link href={n.href} className="block hover:bg-accent">{content}</Link> : content}</li>;
            })}
          </ul>
        )}
        <div className="border-t px-4 py-2.5">
          <Link href="/notificaciones" className="text-xs font-medium text-primary hover:underline">
            Ver todas y configurar avisos
          </Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
