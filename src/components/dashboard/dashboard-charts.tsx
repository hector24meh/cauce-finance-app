"use client";

import { ChartFrame } from "@/components/charts/chart-frame";
import { SeriesChart } from "@/components/charts/series-chart";
import { formatMoney, formatMonthShort, formatShortDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";

export function IncomeExpenseChart({ series }: { series: { month: string; income: string; expense: string }[] }) {
  const data = series.map((s) => ({ label: formatMonthShort(s.month), income: Number(s.income), expense: Number(s.expense) }));
  return (
    <ChartFrame
      title="Ingresos vs. gastos"
      description="Últimos 12 meses · gasto neto de reembolsos; transferencias y pagos de tarjeta excluidos"
      legend={[
        { label: "Ingresos", color: "var(--chart-1)", shape: "rect" },
        { label: "Gastos", color: "var(--chart-2)", shape: "rect" },
      ]}
      table={{ columns: ["Mes", "Ingresos", "Gastos", "Balance"], rows: series.map((s) => [formatMonthShort(s.month), formatMoney(s.income), formatMoney(s.expense), formatMoney(toDecimal(s.income).minus(s.expense))]) }}
    >
      <SeriesChart
        data={data}
        series={[
          { key: "income", label: "Ingresos", color: "var(--chart-1)", kind: "bar" },
          { key: "expense", label: "Gastos", color: "var(--chart-2)", kind: "bar" },
        ]}
        footer={(d) => `Balance ${formatMoney(toDecimal(String(d.income)).minus(String(d.expense)), { signed: true })}`}
      />
    </ChartFrame>
  );
}

export function NetWorthChart({ series }: { series: { month: string; netWorth: string; assets: string; liabilities: string }[] }) {
  const data = series.map((s) => ({ label: formatMonthShort(s.month), netWorth: Number(s.netWorth), assets: Number(s.assets), liabilities: Number(s.liabilities) }));
  return (
    <ChartFrame
      title="Evolución del patrimonio neto"
      description="Cierre de cada mes · activos − pasivos (tarjetas y préstamos)"
      legend={[
        { label: "Patrimonio neto", color: "var(--chart-3)" },
        { label: "Activos", color: "var(--chart-1)", shape: "dashed" },
        { label: "Pasivos", color: "var(--chart-8)", shape: "dashed" },
      ]}
      table={{ columns: ["Mes", "Activos", "Pasivos", "Patrimonio"], rows: series.map((s) => [formatMonthShort(s.month), formatMoney(s.assets), formatMoney(s.liabilities), formatMoney(s.netWorth)]) }}
    >
      <SeriesChart
        data={data}
        zeroLine
        series={[
          { key: "assets", label: "Activos", color: "var(--chart-1)", kind: "line", dashed: true },
          { key: "liabilities", label: "Pasivos", color: "var(--chart-8)", kind: "line", dashed: true },
          { key: "netWorth", label: "Patrimonio neto", color: "var(--chart-3)", kind: "area" },
        ]}
      />
    </ChartFrame>
  );
}

export function AvailableBalanceChart({ series, scope }: { series: { date: string; balance: string }[]; scope: string }) {
  const data = series.map((s) => ({ label: formatShortDate(s.date), balance: Number(s.balance) }));
  return (
    <ChartFrame
      title="Evolución del saldo disponible"
      description={`${scope} · saldo confirmado diario`}
      table={{ columns: ["Fecha", "Saldo"], rows: series.filter((_, i) => i % 5 === 0 || i === series.length - 1).map((s) => [formatShortDate(s.date), formatMoney(s.balance)]) }}
    >
      <SeriesChart data={data} zeroLine series={[{ key: "balance", label: "Saldo", color: "var(--chart-1)", kind: "area" }]} />
    </ChartFrame>
  );
}

export function ForecastMiniChart({ points, minBalance, minDate }: { points: { date: string; balance: string }[]; minBalance: string; minDate: string }) {
  const data = points.map((p) => ({ label: formatShortDate(p.date), balance: Number(p.balance) }));
  return (
    <ChartFrame
      title="Proyección de flujo de efectivo"
      description={`Escenario base, próximos 90 días · mínimo ${formatMoney(minBalance)} el ${formatShortDate(minDate)}`}
      table={{ columns: ["Fecha", "Saldo"], rows: points.filter((_, i) => i % 7 === 0).map((p) => [formatShortDate(p.date), formatMoney(p.balance)]) }}
    >
      <SeriesChart data={data} zeroLine series={[{ key: "balance", label: "Saldo líquido proyectado", color: "var(--chart-1)", kind: "area" }]} />
    </ChartFrame>
  );
}
