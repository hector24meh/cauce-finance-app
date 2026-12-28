"use client";

import { ChartFrame } from "@/components/charts/chart-frame";
import { SeriesChart } from "@/components/charts/series-chart";
import { formatMoney, formatShortDate } from "@/lib/format";

export function BalanceChart({ title, description, points }: { title: string; description?: string; points: { date: string; balance: string }[] }) {
  const data = points.map((p) => ({ label: formatShortDate(p.date), balance: Number(p.balance) }));
  return (
    <ChartFrame
      title={title}
      description={description}
      table={{ columns: ["Fecha", "Saldo"], rows: points.filter((_, i) => i % 7 === 0 || i === points.length - 1).map((p) => [formatShortDate(p.date), formatMoney(p.balance)]) }}
    >
      <SeriesChart data={data} series={[{ key: "balance", label: "Saldo", color: "var(--chart-1)", kind: "area" }]} zeroLine />
    </ChartFrame>
  );
}
