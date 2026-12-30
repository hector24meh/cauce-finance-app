import type { Metadata } from "next";
import dynamic from "next/dynamic";
import { Kpi, KpiStrip, Section } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getUserContext } from "@/lib/auth/context";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/format";
import { moneyToString, sumBy, toDecimal } from "@/lib/money";
import { forecastInputs, historicalCashflow } from "@/services/cashflow-service";
import { listDebts } from "@/services/debt-service";
import { recurringMonthlyTotals } from "@/services/recurring-service";
import type { Assumptions } from "@/lib/finance/forecast";
import { FinancialCalendar } from "@/components/forecasts/financial-calendar";
import { financialCalendar } from "@/services/obligations-service";
import { toISODate } from "@/lib/dates";

const loading = () => <Skeleton className="h-[420px] w-full rounded-lg" />;
const CashflowForecast = dynamic(() => import("@/components/forecasts/cashflow-forecast").then((m) => m.CashflowForecast), { loading });
const CashflowHistoryChart = dynamic(() => import("@/components/forecasts/history-chart").then((m) => m.CashflowHistoryChart), { loading });

export const metadata: Metadata = { title: "Flujo de efectivo" };

export default async function CashflowPage() {
  const { user, today } = await getUserContext();
  const [history, inputs, recurring, debts, saved, calendar] = await Promise.all([
    historicalCashflow(user.id, today, 12),
    forecastInputs(user.id, today),
    recurringMonthlyTotals(user.id),
    listDebts(user.id, today),
    db.financialScenario.findMany({ where: { userId: user.id, kind: "CASHFLOW" }, orderBy: { createdAt: "desc" }, take: 10 }),
    financialCalendar(user.id, today, 45),
  ]);
  const current = history.at(-1);
  const closed = history.filter((h) => !h.partial);
  const avgNet = closed.length ? sumBy(closed, (h) => h.net).dividedBy(closed.length) : null;
  const obligations = sumBy(debts.filter((d) => d.status === "ACTIVE"), (d) => d.paymentAmount);

  return (
    <>
      <PageHeader title="Flujo de efectivo" description="Cuánto efectivo entra, cuánto sale y cuánto tendrás. Se mide sobre cuentas líquidas (bancarias, efectivo, ahorro, digitales)." />
      <div className="space-y-6">
        <KpiStrip>
          <Kpi label="Saldo líquido actual" value={<Money value={inputs.startingBalance} />} hint="Incluye movimientos pendientes" />
          <Kpi label="Flujo neto del mes en curso" value={<Money value={moneyToString(current?.net ?? 0)} tone="auto" signed />} hint={current ? `Entradas ${formatMoney(current.inflow)} · salidas ${formatMoney(current.outflow)}` : undefined} />
          <Kpi label="Flujo neto promedio" value={avgNet ? <Money value={moneyToString(avgNet)} tone="auto" signed /> : "—"} hint={`Últimos ${closed.length} meses cerrados`} />
          <Kpi label="Obligaciones fijas / mes" value={<Money value={moneyToString(recurring.expense.plus(obligations))} />} hint={`Recurrentes ${formatMoney(recurring.expense)} + préstamos ${formatMoney(obligations)}`} />
        </KpiStrip>

        <div data-tour="calendar">
          <Section title="Calendario financiero" description="Próximos 45 días: cuándo recibes ingresos y cuándo debes pagar. Los ingresos se confirman al llegar.">
            <FinancialCalendar entries={calendar} today={toISODate(today)} />
          </Section>
        </div>

        <CashflowHistoryChart rows={history.map((h) => ({ month: h.month, inflow: moneyToString(h.inflow), outflow: moneyToString(h.outflow), closing: moneyToString(h.closing) }))} />

        <Section title="Componentes recurrentes" description="Base de la proyección; edítalos en Movimientos › Recurrentes.">
          <dl className="grid gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-muted-foreground">Ingresos recurrentes</dt><dd className="font-medium tabular">{formatMoney(recurring.income)}/mes</dd></div>
            <div><dt className="text-xs text-muted-foreground">Gastos recurrentes</dt><dd className="font-medium tabular">{formatMoney(recurring.expense)}/mes</dd></div>
            <div><dt className="text-xs text-muted-foreground">Gasto variable promedio</dt><dd className="font-medium tabular">{formatMoney(inputs.variableMonthlyExpense)}/mes</dd></div>
            <div><dt className="text-xs text-muted-foreground">Obligaciones programadas (tarjetas, MSI, préstamos)</dt><dd className="font-medium tabular">{inputs.events.length} pagos · {formatMoney(sumBy(inputs.events, (e) => toDecimal(e.amount).abs()))}</dd></div>
          </dl>
        </Section>

        <Section title="Proyección" description="Modifica los supuestos de cada escenario; la gráfica se recalcula al instante.">
          <CashflowForecast inputs={inputs} saved={saved.map((s) => ({ id: s.id, name: s.name, assumptions: s.assumptions as unknown as Record<"optimistic" | "base" | "pessimistic", Assumptions> }))} />
        </Section>
      </div>
    </>
  );
}
