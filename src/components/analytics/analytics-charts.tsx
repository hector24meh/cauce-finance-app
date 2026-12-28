"use client";

import { ChartFrame } from "@/components/charts/chart-frame";
import { SeriesChart } from "@/components/charts/series-chart";
import { formatMoney, formatMonthShort } from "@/lib/format";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

export function ScoreHistoryChart({ history }: { history: { month: string; score: number | null }[] }) {
  const data = history.map((h) => ({ label: formatMonthShort(h.month), score: h.score }));
  return (
    <ChartFrame title="Evolución del puntaje" description="Ventana móvil de 6 meses por cierre de mes" table={{ columns: ["Mes", "Puntaje"], rows: history.map((h) => [formatMonthShort(h.month), String(h.score ?? "—")]) }} height={200}>
      <SeriesChart data={data} series={[{ key: "score", label: "Puntaje", color: "var(--chart-3)", kind: "area" }]} valueFormatter={(v) => v.toFixed(0)} yFormatter={(v) => v.toFixed(0)} />
    </ChartFrame>
  );
}

export function TrendChart({ months, trendExpense }: { months: { month: string; income: string; expense: string }[]; trendExpense: number[] }) {
  const data = months.map((m, i) => ({ label: formatMonthShort(m.month), income: Number(m.income), expense: Number(m.expense), trend: trendExpense[i] ?? null }));
  return (
    <ChartFrame
      title="Tendencia de ingresos y gastos"
      description="Con línea de tendencia del gasto (regresión lineal, últimos 12 meses)"
      legend={[{ label: "Ingresos", color: "var(--chart-1)" }, { label: "Gastos", color: "var(--chart-2)" }, { label: "Tendencia del gasto", color: "var(--chart-axis)", shape: "dashed" }]}
      table={{ columns: ["Mes", "Ingresos", "Gastos"], rows: months.map((m) => [formatMonthShort(m.month), formatMoney(m.income), formatMoney(m.expense)]) }}
    >
      <SeriesChart
        data={data}
        series={[
          { key: "income", label: "Ingresos", color: "var(--chart-1)", kind: "line" },
          { key: "expense", label: "Gastos", color: "var(--chart-2)", kind: "line" },
          { key: "trend", label: "Tendencia", color: "var(--chart-axis)", kind: "line", dashed: true },
        ]}
      />
    </ChartFrame>
  );
}

export function SavingsRateChart({ rates }: { rates: { month: string; rate: number | null }[] }) {
  const data = rates.map((r) => ({ label: formatMonthShort(r.month), rate: r.rate === null ? null : Number(r.rate.toFixed(1)), target: 20 }));
  return (
    <ChartFrame
      title="Evolución de la tasa de ahorro"
      description="Meta de referencia: 20 %"
      legend={[{ label: "Tasa de ahorro", color: "var(--chart-3)" }, { label: "Meta 20 %", color: "var(--chart-axis)", shape: "dashed" }]}
      table={{ columns: ["Mes", "Tasa"], rows: rates.map((r) => [formatMonthShort(r.month), r.rate === null ? "—" : `${r.rate.toFixed(1)}%`]) }}
      height={220}
    >
      <SeriesChart
        data={data}
        zeroLine
        valueFormatter={(v) => `${v.toFixed(1)}%`}
        yFormatter={(v) => `${v}%`}
        series={[{ key: "target", label: "Meta", color: "var(--chart-axis)", kind: "line", dashed: true }, { key: "rate", label: "Tasa de ahorro", color: "var(--chart-3)", kind: "bar" }]}
      />
    </ChartFrame>
  );
}

export function SeasonalityChart({ index }: { index: { month: number; index: number; samples: number }[] }) {
  const data = index.map((s) => ({ label: MONTHS[s.month - 1], index: Number((s.index * 100).toFixed(0)), base: 100 }));
  return (
    <ChartFrame
      title="Estacionalidad del gasto"
      description="Índice por mes: 100 = mes típico; 130 = 30 % más gasto de lo normal"
      table={{ columns: ["Mes", "Índice", "Meses observados"], rows: index.map((s) => [MONTHS[s.month - 1], (s.index * 100).toFixed(0), String(s.samples)]) }}
      height={220}
    >
      <SeriesChart
        data={data}
        valueFormatter={(v) => v.toFixed(0)}
        yFormatter={(v) => v.toFixed(0)}
        series={[{ key: "base", label: "Mes típico", color: "var(--chart-axis)", kind: "line", dashed: true }, { key: "index", label: "Índice", color: "var(--chart-1)", kind: "bar" }]}
      />
    </ChartFrame>
  );
}

export function NetWorthProjectionChart({ history, projection }: { history: { month: string; netWorth: string }[]; projection: { month: string; value: number }[] }) {
  const data = [
    ...history.map((h) => ({ label: formatMonthShort(h.month), actual: Number(h.netWorth), projected: null as number | null })),
    ...projection.map((p) => ({ label: formatMonthShort(p.month), actual: null as number | null, projected: Math.round(p.value) })),
  ];
  if (history.length) data[history.length - 1].projected = Number(history.at(-1)!.netWorth);
  return (
    <ChartFrame
      title="Proyección del patrimonio neto"
      description="Tendencia lineal de los últimos 12 cierres extendida 12 meses"
      legend={[{ label: "Histórico", color: "var(--chart-3)" }, { label: "Proyectado", color: "var(--chart-3)", shape: "dashed" }]}
      table={{ columns: ["Mes", "Valor"], rows: data.map((d) => [d.label, formatMoney(d.actual ?? d.projected ?? 0)]) }}
    >
      <SeriesChart data={data} series={[{ key: "actual", label: "Histórico", color: "var(--chart-3)", kind: "area" }, { key: "projected", label: "Proyectado", color: "var(--chart-3)", kind: "line", dashed: true }]} />
    </ChartFrame>
  );
}
