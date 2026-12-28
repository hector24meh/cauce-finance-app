"use client";

import { ChartFrame } from "@/components/charts/chart-frame";
import { SeriesChart } from "@/components/charts/series-chart";
import { formatMoney, formatMonthShort } from "@/lib/format";
import { sum } from "@/lib/money";

export function ObligationsChart({ series }: { series: { month: string; installments: string; loans: string }[] }) {
  const data = series.map((s) => ({ label: formatMonthShort(s.month), installments: Number(s.installments), loans: Number(s.loans) }));
  return (
    <ChartFrame
      title="Proyección de obligaciones futuras"
      description="Mensualidades MSI programadas y pagos de préstamos de los próximos 12 meses"
      legend={[{ label: "Meses sin intereses", color: "var(--chart-1)", shape: "rect" }, { label: "Préstamos", color: "var(--chart-2)", shape: "rect" }]}
      table={{ columns: ["Mes", "MSI", "Préstamos", "Total"], rows: series.map((s) => [formatMonthShort(s.month), formatMoney(s.installments), formatMoney(s.loans), formatMoney(sum([s.installments, s.loans]))]) }}
      height={220}
    >
      <SeriesChart
        data={data}
        series={[
          { key: "installments", label: "Meses sin intereses", color: "var(--chart-1)", kind: "bar", stackId: "o" },
          { key: "loans", label: "Préstamos", color: "var(--chart-2)", kind: "bar", stackId: "o" },
        ]}
      />
    </ChartFrame>
  );
}
