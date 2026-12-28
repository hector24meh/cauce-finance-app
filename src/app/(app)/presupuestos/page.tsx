import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Pencil, PieChart, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DeleteBudgetButton, DuplicateBudgetButton } from "@/components/budgets/budget-actions";
import { BudgetFormDialog } from "@/components/budgets/budget-form-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Kpi, KpiStrip, Section } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { getUserContext } from "@/lib/auth/context";
import { nextMonth, previousMonth } from "@/lib/dates";
import { formatMoney, formatMonth, formatPercent } from "@/lib/format";
import { moneyToString } from "@/lib/money";
import { cn } from "@/lib/utils";
import { db } from "@/lib/db";
import { getBudgetStatus, previousMonthlyBudget } from "@/services/budget-service";
import type { BudgetInput } from "@/schemas/budget";

export const metadata: Metadata = { title: "Presupuestos" };

const STATUS = {
  ok: { label: "En rango", icon: CheckCircle2, className: "text-positive", bar: "bg-primary" },
  warning: { label: "Cerca del límite", icon: AlertTriangle, className: "text-warning", bar: "bg-warning" },
  over: { label: "Excedido", icon: CircleAlert, className: "text-negative", bar: "bg-negative" },
} as const;

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<{ period?: string; year?: string; month?: string }> }) {
  const { user, today } = await getUserContext();
  const sp = await searchParams;
  const period = sp.period === "ANNUAL" ? "ANNUAL" : "MONTHLY";
  const year = Number(sp.year) || today.getUTCFullYear();
  const month = period === "ANNUAL" ? 0 : Math.min(Math.max(Number(sp.month) || today.getUTCMonth() + 1, 1), 12);
  const label = period === "ANNUAL" ? `Año ${year}` : formatMonth(year, month);

  const [budget, categories] = await Promise.all([
    db.budget.findUnique({ where: { userId_period_year_month: { userId: user.id, period, year, month } }, select: { id: true } }),
    db.category.findMany({ where: { userId: user.id, kind: "EXPENSE", archived: false }, select: { id: true, name: true, color: true }, orderBy: { name: "asc" } }),
  ]);
  const status = budget ? await getBudgetStatus(user.id, budget.id, today) : null;
  const previous = !budget && period === "MONTHLY" ? await previousMonthlyBudget(user.id, year, month) : null;

  const prev = period === "ANNUAL" ? { year: year - 1, month: 0 } : previousMonth(year, month);
  const next = period === "ANNUAL" ? { year: year + 1, month: 0 } : nextMonth(year, month);
  const href = (y: number, m: number) => `/presupuestos?period=${period}&year=${y}${period === "MONTHLY" ? `&month=${m}` : ""}`;

  const newValues: BudgetInput = {
    name: period === "ANNUAL" ? `Presupuesto ${year}` : `Presupuesto ${formatMonth(year, month)}`,
    period,
    year,
    month,
    totalLimit: null,
    alertThreshold: 80,
    items: [],
  };

  return (
    <>
      <PageHeader
        title="Presupuestos"
        description="Límites por categoría para cada mes o año, con consumo calculado sobre tus movimientos confirmados."
        actions={
          <Tabs value={period}>
            <TabsList>
              <TabsTrigger value="MONTHLY" asChild><Link href={`/presupuestos?period=MONTHLY&year=${year}`}>Mensual</Link></TabsTrigger>
              <TabsTrigger value="ANNUAL" asChild><Link href={`/presupuestos?period=ANNUAL&year=${year}`}>Anual</Link></TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />

      <div className="mb-6 flex items-center gap-2">
        <Button asChild variant="outline" size="icon" aria-label="Periodo anterior"><Link href={href(prev.year, prev.month)}><ChevronLeft /></Link></Button>
        <p className="min-w-40 text-center font-medium">{label}</p>
        <Button asChild variant="outline" size="icon" aria-label="Periodo siguiente"><Link href={href(next.year, next.month)}><ChevronRight /></Link></Button>
      </div>

      {!status ? (
        <EmptyState
          icon={PieChart}
          title={`Sin presupuesto para ${label.toLowerCase()}`}
          description="Asigna límites por categoría para controlar tu gasto y recibir alertas antes de excederte."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {previous && <DuplicateBudgetButton sourceId={previous.id} year={year} month={month} label={`Duplicar ${formatMonth(previous.year, previous.month)}`} />}
              <BudgetFormDialog title="Nuevo presupuesto" initial={{ values: newValues }} categories={categories} trigger={<Button><Plus /> Crear presupuesto</Button>} />
            </div>
          }
        />
      ) : (
        <div className="space-y-6">
          <KpiStrip>
            <Kpi label="Presupuestado" value={<Money value={moneyToString(status.overall.limit)} />} hint={status.budget.totalLimit ? "Límite general" : "Suma de categorías"} />
            <Kpi label="Consumido" value={<Money value={moneyToString(status.overall.spent)} />} hint={`${formatPercent(status.overall.usedPct)} utilizado`} />
            <Kpi
              label="Restante"
              value={<Money value={moneyToString(status.overall.remaining)} tone={status.overall.remaining.isNegative() ? "negative" : "none"} />}
              hint={status.overall.remaining.isNegative() ? "Excedido" : `${status.totalDays - status.elapsedDays} días por transcurrir`}
            />
            <Kpi
              label="Proyección al cierre"
              value={<Money value={moneyToString(status.overall.projected)} tone={status.overall.projected.greaterThan(status.overall.limit) ? "negative" : "none"} />}
              hint="Al ritmo actual de gasto"
              formula="Consumido × días del periodo / días transcurridos"
            />
          </KpiStrip>

          <Section
            title={status.budget.name}
            description={`Alerta al ${status.budget.alertThreshold} % · día ${status.elapsedDays} de ${status.totalDays}`}
            actions={
              <>
                {period === "MONTHLY" && (
                  <DuplicateBudgetButton sourceId={status.budget.id} year={next.year} month={next.month} label={`Duplicar a ${formatMonth(next.year, next.month)}`} />
                )}
                <BudgetFormDialog
                  title="Editar presupuesto"
                  initial={{
                    id: status.budget.id,
                    values: {
                      name: status.budget.name,
                      period: status.budget.period,
                      year: status.budget.year,
                      month: status.budget.month,
                      totalLimit: status.budget.totalLimit?.toFixed(2) ?? null,
                      alertThreshold: status.budget.alertThreshold,
                      items: status.items.map((i) => ({ categoryId: i.category.id, limit: i.limit.toFixed(2) })),
                    },
                  }}
                  categories={categories}
                  trigger={<Button variant="outline"><Pencil /> Editar</Button>}
                />
                <DeleteBudgetButton budgetId={status.budget.id} name={status.budget.name} />
              </>
            }
          >
            {status.items.length === 0 ? (
              <p className="text-sm text-muted-foreground">Este presupuesto sólo tiene límite general.</p>
            ) : (
              <ul className="divide-y">
                {status.items.map((i) => {
                  const s = STATUS[i.status];
                  return (
                    <li key={i.id} className="grid gap-2 py-3.5 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_auto] sm:items-center sm:gap-6">
                      <div className="flex items-center gap-2.5">
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: i.category.color }} aria-hidden />
                        <span className="truncate font-medium">{i.category.name}</span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={Number(i.usedPct.toFixed(0))} aria-valuemin={0} aria-valuemax={100} aria-label={`${i.category.name}: ${formatPercent(i.usedPct)} utilizado`}>
                          <div className={cn("h-full rounded-full", s.bar)} style={{ width: `${Math.min(Number(i.usedPct.toFixed(1)), 100)}%` }} />
                        </div>
                        <p className="flex justify-between text-xs text-muted-foreground tabular">
                          <span>{formatMoney(i.spent)} de {formatMoney(i.limit)}</span>
                          <span>{i.remaining.isNegative() ? `${formatMoney(i.remaining.negated())} de más` : `${formatMoney(i.remaining)} restante`}</span>
                        </p>
                      </div>
                      <div className={cn("flex items-center gap-1.5 text-sm tabular sm:justify-end", s.className)}>
                        <s.icon className="size-4" aria-hidden />
                        <span className="font-medium">{formatPercent(i.usedPct, { digits: 0 })}</span>
                        <span className="text-xs text-muted-foreground">{s.label}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {status.unbudgeted.greaterThan(0) && (
              <p className="mt-5 border-t pt-4 text-sm text-muted-foreground">
                Gasto en categorías sin presupuesto: <span className="font-medium text-foreground tabular">{formatMoney(status.unbudgeted)}</span>
              </p>
            )}
          </Section>
        </div>
      )}
    </>
  );
}
