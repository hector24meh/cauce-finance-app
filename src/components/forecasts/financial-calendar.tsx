import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { Money } from "@/components/shared/money";
import { parseISODate } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CalendarEntry } from "@/services/obligations-service";

const DAY = new Intl.DateTimeFormat("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Lista por día de los próximos ingresos y pagos, con el total de cada día. */
export function FinancialCalendar({ entries, today }: { entries: CalendarEntry[]; today: string }) {
  if (!entries.length) {
    return <p className="py-6 text-sm text-muted-foreground">Sin ingresos ni pagos programados. Registra tu nómina y tus pagos fijos en <Link href="/transacciones/recurrentes" className="text-foreground underline underline-offset-4">Recurrentes</Link> para verlos aquí.</p>;
  }
  const days = [...new Set(entries.map((e) => e.date))];
  return (
    <ol className="divide-y">
      {days.map((d) => {
        const items = entries.filter((e) => e.date === d);
        const net = items.reduce((a, e) => a + (e.direction === "in" ? 1 : -1) * Number(e.amount), 0);
        return (
          <li key={d} className="grid gap-2 py-3 sm:grid-cols-[120px_1fr]">
            <div className="text-sm">
              <span className={cn("font-medium first-letter:uppercase", d === today && "text-primary")}>{d === today ? "Hoy" : DAY.format(parseISODate(d)).replace(/\./g, "")}</span>
              {items.length > 1 && <span className="block text-xs text-muted-foreground tabular">{net >= 0 ? "+" : "−"}{formatMoney(Math.abs(net).toFixed(2))}</span>}
            </div>
            <ul className="space-y-1.5">
              {items.map((e) => (
                <li key={e.key}>
                  <Link href={e.href} className="flex items-center gap-2.5 text-sm hover:opacity-80">
                    {e.direction === "in" ? <ArrowDownLeft className="size-4 shrink-0 text-positive" aria-label="Ingreso" /> : <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" aria-label="Pago" />}
                    <span className="min-w-0 flex-1 truncate">{e.title} <span className="text-xs text-muted-foreground">· {e.detail}</span></span>
                    <Money value={e.direction === "in" ? e.amount : `-${e.amount}`} signed={e.direction === "in"} tone={e.direction === "in" ? "auto" : "none"} className="shrink-0 font-medium" />
                  </Link>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}
