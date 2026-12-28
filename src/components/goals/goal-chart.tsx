"use client";

import { ChartFrame } from "@/components/charts/chart-frame";
import { SeriesChart } from "@/components/charts/series-chart";
import { formatMoney, formatMonthShort } from "@/lib/format";

export function GoalChart({ series, color }: { series: { month: string; accumulated: string; plan: string }[]; color: string }) {
  const data = series.map((s) => ({ label: formatMonthShort(s.month), accumulated: Number(s.accumulated), plan: Number(s.plan) }));
  return (
    <ChartFrame
      title="Avance acumulado vs. plan"
      description="El plan es lineal desde la fecha de inicio hasta la fecha objetivo"
      legend={[{ label: "Acumulado", color }, { label: "Plan", color: "var(--chart-axis)", shape: "dashed" }]}
      table={{ columns: ["Mes", "Acumulado", "Plan"], rows: series.map((s) => [formatMonthShort(s.month), formatMoney(s.accumulated), formatMoney(s.plan)]) }}
    >
      <SeriesChart
        data={data}
        series={[
          { key: "plan", label: "Plan", color: "var(--chart-axis)", kind: "line", dashed: true },
          { key: "accumulated", label: "Acumulado", color, kind: "area" },
        ]}
      />
    </ChartFrame>
  );
}
