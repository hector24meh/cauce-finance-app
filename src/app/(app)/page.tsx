import type { Metadata } from "next";
import { LayoutGrid } from "lucide-react";
import { BarList } from "@/components/charts/bar-list";
import { GlobalFilters } from "@/components/dashboard/global-filters";
import { AvailableBalanceChart, IncomeExpenseChart, NetWorthChart } from "@/components/dashboard/lazy-charts";
import { EmptyState } from "@/components/shared/empty-state";
import { Kpi, KpiStrip, Section } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { NewTransactionButton } from "@/components/transactions/transaction-table";
import { ACCOUNT_TYPE_LABEL } from "@/config/labels";
import { getUserContext } from "@/lib/auth/context";
import { toISODate } from "@/lib/dates";
import { formatMoney, formatPercent } from "@/lib/format";
import { sumBy } from "@/lib/money";
import { type PeriodParams, resolvePeriod } from "@/lib/period";
import { getDashboard, type KpiDTO } from "@/services/dashboard-service";
import { getTransactionFormOptions } from "@/services/form-options-service";
import { DashboardPlanning } from "@/components/dashboard/dashboard-planning";
import { DashboardOutlook } from "@/components/dashboard/dashboard-outlook";

export const metadata: Metadata = { title: "Resumen financiero" };

function trendOf(k: KpiDTO): "up" | "down" | "flat" {
  if (!k.delta) return "flat";
  const d = Number(k.delta);
  return d > 0 ? "up" : d < 0 ? "down" : "flat";
}

function favorable(k: KpiDTO, higherIsBetter: boolean): boolean | null {
  const t = trendOf(k);
  if (t === "flat") return null;
  return (t === "up") === higherIsBetter;
}

/** Variación en % para montos; en puntos porcentuales para tasas. */
function moneyChange(k: KpiDTO) {
  return k.changePct ? formatPercent(k.changePct, { signed: true }) : null;
}
function ppChange(k: KpiDTO) {
  return k.delta ? `${Number(k.delta) > 0 ? "+" : Number(k.delta) < 0 ? "−" : ""}${Math.abs(Number(k.delta)).toFixed(1)} pp` : null;
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<PeriodParams> }) {
  const { user, today } = await getUserContext();
  const period = resolvePeriod(await searchParams, today);
  const [data, options] = await Promise.all([getDashboard(user.id, period, today), getTransactionFormOptions(user.id)]);
  const k = data.kpis;
  const thisYear = today.getUTCFullYear();

  return (
    <>
      <PageHeader
        title="Resumen financiero"
        description={`${period.label}${period.accountId ? ` · ${data.balanceScopeLabel}` : ""} · comparado contra ${period.previousLabel}`}
        actions={<NewTransactionButton options={options} today={toISODate(today)} />}
      />
      <GlobalFilters
        currentYear={thisYear}
        currentMonth={today.getUTCMonth() + 1}
        years={Array.from({ length: 6 }, (_, i) => thisYear - 4 + i)}
        accounts={options.accounts.map((a) => ({ value: a.id, label: a.name, color: a.color, group: ACCOUNT_TYPE_LABEL[a.type] }))}
        categories={options.categories.filter((c) => c.kind === "EXPENSE").map((c) => ({ value: c.id, label: c.name, color: c.color }))}
      />

      {!data.hasData ? (
        <EmptyState
          icon={LayoutGrid}
          title="Tu resumen aparecerá aquí"
          description="Crea tus cuentas y registra movimientos. Todos los indicadores se calculan con tus datos reales."
          action={<NewTransactionButton options={options} today={toISODate(today)} label="Registrar primer movimiento" />}
        />
      ) : (
        <div className="space-y-6">
          <KpiStrip>
            <Kpi label="Ingresos" value={<Money value={k.income.value} />} change={moneyChange(k.income)} trend={trendOf(k.income)} favorable={favorable(k.income, true)} hint={k.income.interpretation} />
            <Kpi label="Gastos" value={<Money value={k.expense.value} />} change={moneyChange(k.expense)} trend={trendOf(k.expense)} favorable={favorable(k.expense, false)} hint={k.expense.interpretation} formula="Egresos − reembolsos. No incluye transferencias, pagos de tarjeta ni abonos a capital." />
            <Kpi label="Balance del periodo" value={<Money value={k.balance.value} tone="auto" signed />} change={moneyChange(k.balance)} trend={trendOf(k.balance)} favorable={favorable(k.balance, true)} hint={k.balance.interpretation} formula="Ingresos − gastos" />
            <Kpi label="Patrimonio neto" value={<Money value={k.netWorth.value} tone={Number(k.netWorth.value) < 0 ? "negative" : "none"} />} change={moneyChange(k.netWorth)} trend={trendOf(k.netWorth)} favorable={favorable(k.netWorth, true)} hint="Total, todas las cuentas" formula="Activos totales − pasivos totales" />
            <Kpi label="Tasa de ahorro" value={k.savingsRate.value ? formatPercent(k.savingsRate.value) : "—"} change={ppChange(k.savingsRate)} trend={trendOf(k.savingsRate)} favorable={favorable(k.savingsRate, true)} hint={k.savingsRate.interpretation} formula="(Ingresos − gastos) / ingresos × 100" />
            <Kpi label="Liquidez disponible" value={<Money value={k.liquidity.value} />} change={moneyChange(k.liquidity)} trend={trendOf(k.liquidity)} favorable={favorable(k.liquidity, true)} hint={k.liquidity.interpretation} formula="Saldo de cuentas bancarias, efectivo, ahorro y digitales" />
            <Kpi label="Endeudamiento" value={k.leverage.value ? formatPercent(k.leverage.value) : "—"} change={ppChange(k.leverage)} trend={trendOf(k.leverage)} favorable={favorable(k.leverage, false)} hint={k.leverage.interpretation} formula="Pasivos totales / activos totales × 100" />
            <Kpi label="Capacidad de ahorro" value={<Money value={k.savingsCapacity.value} tone={Number(k.savingsCapacity.value) < 0 ? "negative" : "none"} />} hint={k.savingsCapacity.interpretation} formula="Ingreso regular promedio − gasto esencial promedio − pagos de deuda promedio (últimos 6 meses completos)" />
          </KpiStrip>

          <div className="grid gap-6 xl:grid-cols-2">
            <IncomeExpenseChart series={data.incomeExpenseSeries} />
            <NetWorthChart series={data.netWorthSeries} />
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
            <Section title="Distribución de gastos" description={`${period.label} · gasto neto por categoría`}>
              {data.expenseByCategory.length === 0 ? (
                <p className="py-10 text-center text-sm text-muted-foreground">Sin gastos en el periodo.</p>
              ) : (
                <BarList
                  items={data.expenseByCategory.slice(0, 8).map((c) => ({
                    key: c.id,
                    label: c.name,
                    value: Number(c.total),
                    valueLabel: formatMoney(c.total),
                    secondary: `${c.share}%`,
                    dotColor: c.color,
                  }))}
                />
              )}
              {data.expenseByCategory.length > 8 && (
                <p className="mt-4 text-xs text-muted-foreground">
                  + {data.expenseByCategory.length - 8} categorías más ({formatMoney(sumBy(data.expenseByCategory.slice(8), (c) => c.total))})
                </p>
              )}
            </Section>
            <AvailableBalanceChart series={data.balanceSeries} scope={data.balanceScopeLabel} />
          </div>

          <DashboardPlanning userId={user.id} period={period} today={today} />

          <DashboardOutlook userId={user.id} today={today} />

        </div>
      )}
    </>
  );
}
