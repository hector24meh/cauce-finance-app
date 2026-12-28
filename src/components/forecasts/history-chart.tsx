"use client";

import { ChartFrame } from "@/components/charts/chart-frame";
import { SeriesChart } from "@/components/charts/series-chart";
import { formatMoney, formatMonthShort } from "@/lib/format";

export function CashflowHistoryChart({ rows }: { rows: { month: string; inflow: string; outflow: string; closing: string }[] }) {
  const data = rows.map((r) => ({ label: formatMonthShort(r.month), inflow: Number(r.inflow), outflow: -Number(r.outflow), closing: Number(r.closing) }));
  return (
    <ChartFrame
      title="Flujo de efectivo histórico"
      description="Entradas y salidas de cuentas líquidas; transferencias entre ellas excluidas"
      legend={[{ label: "Entradas", color: "var(--chart-3)", shape: "rect" }, { label: "Salidas", color: "var(--chart-2)", shape: "rect" }, { label: "Saldo final", color: "var(--chart-1)" }]}
      table={{ columns: ["Mes", "Entradas", "Salidas", "Saldo final"], rows: rows.map((r) => [formatMonthShort(r.month), formatMoney(r.inflow), formatMoney(r.outflow), formatMoney(r.closing)]) }}
      height={280}
    >
      <SeriesChart
        data={data}
        zeroLine
        series={[
          { key: "inflow", label: "Entradas", color: "var(--chart-3)", kind: "bar" },
          { key: "outflow", label: "Salidas", color: "var(--chart-2)", kind: "bar" },
          { key: "closing", label: "Saldo final", color: "var(--chart-1)", kind: "line" },
        ]}
      />
    </ChartFrame>
  );
}
