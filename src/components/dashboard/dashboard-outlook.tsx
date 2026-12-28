import Link from "next/link";
import { BAND } from "@/components/analytics/health-score-card";
import { ForecastMiniChart } from "@/components/dashboard/lazy-charts";
import { Section } from "@/components/shared/kpi";
import { parseISODate } from "@/lib/dates";
import { forecastCashflow, SCENARIO_PRESETS } from "@/lib/finance/forecast";
import type { RecurrenceFrequency } from "@/lib/finance/recurrence";
import { cn } from "@/lib/utils";
import { getHealthScore } from "@/services/analytics-service";
import { forecastInputs } from "@/services/cashflow-service";

/** Proyección de liquidez a 90 días y salud financiera. Server Component. */
export async function DashboardOutlook({ userId, today }: { userId: string; today: Date }) {
  const [inputs, health] = await Promise.all([forecastInputs(userId, today), getHealthScore(userId, today)]);
  const result = forecastCashflow({
    start: today,
    horizonDays: 90,
    startingBalance: inputs.startingBalance,
    recurring: inputs.recurring.map((r) => ({ ...r, frequency: r.frequency as RecurrenceFrequency, startDate: parseISODate(r.startDate), endDate: r.endDate ? parseISODate(r.endDate) : null })),
    variableMonthlyIncome: inputs.variableMonthlyIncome,
    variableMonthlyExpense: inputs.variableMonthlyExpense,
    events: inputs.events.map((e) => ({ ...e, date: parseISODate(e.date) })),
    assumptions: SCENARIO_PRESETS.base,
  });
  const s = health.current;
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <ForecastMiniChart points={result.points.map((p) => ({ date: p.date, balance: p.balance.toFixed(2) }))} minBalance={result.minBalance.toFixed(2)} minDate={result.minDate} />
      <Section title="Salud financiera" actions={<Link href="/analisis" className="text-xs font-medium text-primary hover:underline">Detalle</Link>}>
        <div className="flex items-end gap-2">
          <span className="font-heading text-5xl leading-none font-semibold tabular">{s.score ?? "—"}</span>
          <span className="pb-1 text-sm text-muted-foreground">/ 100</span>
          <span className={cn("ml-auto pb-1 text-sm font-medium", BAND[s.band].className)}>{BAND[s.band].label}</span>
        </div>
        <ul className="mt-5 space-y-2">
          {s.components.filter((c) => c.score !== null).map((c) => (
            <li key={c.key} className="flex items-center gap-3 text-xs">
              <span className="w-36 shrink-0 truncate text-muted-foreground">{c.label}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary"><div className={cn("h-full rounded-full", (c.score ?? 0) >= 70 ? "bg-primary" : (c.score ?? 0) >= 50 ? "bg-warning" : "bg-negative")} style={{ width: `${c.score}%` }} /></div>
              <span className="w-7 text-right tabular">{c.score?.toFixed(0)}</span>
            </li>
          ))}
        </ul>
        {s.recommendations[0] && <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">{s.recommendations[0]}</p>}
        <p className="mt-3 text-[11px] text-muted-foreground">Indicador interno; no es una calificación crediticia.</p>
      </Section>
    </div>
  );
}
