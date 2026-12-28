import Link from "next/link";
import { CreditCard, Landmark, Repeat } from "lucide-react";
import { BarList } from "@/components/charts/bar-list";
import { GoalProgressBar } from "@/components/goals/goal-progress-bar";
import { Section } from "@/components/shared/kpi";
import { GOAL_STATUS } from "@/config/labels";
import { formatDate, formatMoney, formatPercent } from "@/lib/format";
import { percentOf } from "@/lib/money";
import type { ResolvedPeriod } from "@/lib/period";
import { currentMonthBudgetStatus } from "@/services/budget-service";
import { listGoalsWithProgress } from "@/services/goal-service";
import { upcomingObligations } from "@/services/obligations-service";
import { cn } from "@/lib/utils";

const KIND_ICON = { card: CreditCard, loan: Landmark, recurring: Repeat } as const;

/** Presupuesto vs. real, progreso de metas y próximos pagos. Server Component. */
export async function DashboardPlanning({ userId, period, today }: { userId: string; period: ResolvedPeriod; today: Date }) {
  const budgetYear = period.kind === "month" ? period.from.getUTCFullYear() : today.getUTCFullYear();
  const budgetMonth = period.kind === "month" ? period.from.getUTCMonth() + 1 : today.getUTCMonth() + 1;
  const [budget, goals, obligations] = await Promise.all([
    currentMonthBudgetStatus(userId, budgetYear, budgetMonth, today),
    listGoalsWithProgress(userId, today),
    upcomingObligations(userId, today, 30),
  ]);
  const activeGoals = goals.filter((g) => g.status !== "ACHIEVED").slice(0, 4);

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Section
        title="Presupuesto vs. gasto real"
        description={budget ? `${budget.budget.name} · ${formatPercent(budget.overall.usedPct, { digits: 0 })} utilizado` : "Mes del periodo seleccionado"}
        actions={<Link href="/presupuestos" className="text-xs font-medium text-primary hover:underline">Ver</Link>}
      >
        {!budget || budget.items.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">Sin presupuesto para este mes. <Link href="/presupuestos" className="text-foreground underline underline-offset-4">Crear uno</Link></p>
        ) : (
          <BarList
            mode="progress"
            items={budget.items.slice(0, 6).map((i) => ({
              key: i.id,
              label: i.category.name,
              dotColor: i.category.color,
              value: Number(i.spent.toFixed(2)),
              valueLabel: formatMoney(i.spent),
              secondary: `de ${formatMoney(i.limit)}`,
              percent: Number(i.usedPct.toFixed(1)),
              status: i.status,
            }))}
          />
        )}
      </Section>

      <Section title="Progreso de metas" actions={<Link href="/metas" className="text-xs font-medium text-primary hover:underline">Ver</Link>}>
        {activeGoals.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">Sin metas activas. <Link href="/metas" className="text-foreground underline underline-offset-4">Crear una</Link></p>
        ) : (
          <ul className="space-y-4">
            {activeGoals.map((g) => (
              <li key={g.id} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <Link href={`/metas/${g.id}`} className="truncate font-medium hover:underline">{g.name}</Link>
                  <span className={cn("shrink-0 text-xs", GOAL_STATUS[g.progress.status].className)}>{GOAL_STATUS[g.progress.status].label}</span>
                </div>
                <GoalProgressBar progressPct={Number(g.progress.progressPct.toFixed(1))} expectedPct={Number((percentOf(g.progress.expectedToDate, g.targetAmount) ?? 0).toFixed(1))} color={g.color} />
                <p className="flex justify-between text-xs text-muted-foreground tabular">
                  <span>{formatMoney(g.accumulated)} de {formatMoney(g.targetAmount)}</span>
                  <span>{formatMoney(g.progress.requiredMonthly)}/mes</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Próximos pagos y obligaciones" description="Siguientes 30 días">
        {obligations.length === 0 ? (
          <p className="py-6 text-sm text-muted-foreground">Sin pagos programados.</p>
        ) : (
          <ul className="-my-2 divide-y">
            {obligations.slice(0, 7).map((o) => {
              const Icon = KIND_ICON[o.kind];
              const overdue = o.date < today;
              return (
                <li key={o.key}>
                  <Link href={o.href} className="flex items-center gap-3 py-2.5 hover:opacity-80">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary"><Icon className="size-4 text-muted-foreground" aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{o.title}</span>
                      <span className={cn("block truncate text-xs", overdue ? "text-negative" : "text-muted-foreground")}>{formatDate(o.date)} · {o.detail}</span>
                    </span>
                    <span className="shrink-0 text-sm font-medium tabular">{formatMoney(o.amount)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}
