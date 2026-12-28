"use client";

import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartTooltipContent } from "@/components/charts/chart-tooltip";
import { formatAxisMoney, formatMoney } from "@/lib/format";

export interface SeriesDef {
  key: string;
  label: string;
  color: string;
  kind: "line" | "area" | "bar";
  dashed?: boolean;
  stackId?: string;
}

export type SeriesDatum = { label: string } & Record<string, number | string | null>;

/**
 * Serie temporal genérica (líneas 2px, barras con extremos redondeados de 4px y 2px de
 * separación, rejilla recesiva, crosshair que muestra todas las series en el X).
 */
export function SeriesChart({
  data,
  series,
  valueFormatter = (v) => formatMoney(v),
  yFormatter = formatAxisMoney,
  zeroLine = false,
  footer,
}: {
  data: SeriesDatum[];
  series: SeriesDef[];
  valueFormatter?: (v: number) => string;
  yFormatter?: (v: number) => string;
  zeroLine?: boolean;
  footer?: (datum: SeriesDatum) => string | undefined;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 4 }} barGap={2} barCategoryGap="28%">
        <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
          minTickGap={16}
          tickMargin={8}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          tick={{ fill: "var(--chart-axis)", fontSize: 11 }}
          tickFormatter={yFormatter}
          width={64}
        />
        {zeroLine && <ReferenceLine y={0} stroke="var(--chart-axis)" strokeOpacity={0.5} />}
        <Tooltip
          cursor={{ stroke: "var(--chart-axis)", strokeOpacity: 0.35, fill: "var(--chart-grid)", fillOpacity: 0.5 }}
          content={({ active, payload, label }) =>
            active && payload?.length ? (
              <ChartTooltipContent
                title={String(label)}
                rows={series
                  .filter((s) => payload.some((p) => p.dataKey === s.key && p.value !== null && p.value !== undefined))
                  .map((s) => ({
                    label: s.label,
                    color: s.color,
                    value: valueFormatter(Number(payload.find((p) => p.dataKey === s.key)?.value ?? 0)),
                  }))}
                footer={footer?.(payload[0].payload as SeriesDatum)}
              />
            ) : null
          }
        />
        {series.map((s, index) => {
          if (s.kind === "bar") {
            // En barras apiladas sólo el segmento superior lleva extremos redondeados; 2px de
            // trazo del color de superficie separa los segmentos.
            const isTop = !s.stackId || !series.slice(index + 1).some((o) => o.stackId === s.stackId);
            return (
              <Bar
                key={s.key}
                dataKey={s.key}
                name={s.label}
                fill={s.color}
                radius={isTop ? [4, 4, 0, 0] : 0}
                maxBarSize={28}
                stackId={s.stackId}
                stroke={s.stackId ? "var(--card)" : undefined}
                strokeWidth={s.stackId ? 2 : 0}
                isAnimationActive={false}
              />
            );
          }
          if (s.kind === "area") {
            return (
              <Area
                key={s.key}
                dataKey={s.key}
                name={s.label}
                type="monotone"
                stroke={s.color}
                strokeWidth={2}
                fill={s.color}
                fillOpacity={0.1}
                strokeDasharray={s.dashed ? "5 4" : undefined}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                isAnimationActive={false}
                connectNulls
              />
            );
          }
          return (
            <Line
              key={s.key}
              dataKey={s.key}
              name={s.label}
              type="monotone"
              stroke={s.color}
              strokeWidth={2}
              strokeDasharray={s.dashed ? "5 4" : undefined}
              dot={false}
              activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
              isAnimationActive={false}
              connectNulls
            />
          );
        })}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
