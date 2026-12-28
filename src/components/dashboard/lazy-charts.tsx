"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/skeleton";

/** Carga diferida de Recharts: el dashboard pinta KPIs de inmediato y las gráficas después. */
function ChartSkeleton() {
  return (
    <div className="rounded-lg border bg-card p-5">
      <Skeleton className="mb-2 h-4 w-40" />
      <Skeleton className="mb-6 h-3 w-64" />
      <Skeleton className="h-[220px] w-full" />
    </div>
  );
}

export const IncomeExpenseChart = dynamic(() => import("./dashboard-charts").then((m) => m.IncomeExpenseChart), { ssr: false, loading: ChartSkeleton });
export const NetWorthChart = dynamic(() => import("./dashboard-charts").then((m) => m.NetWorthChart), { ssr: false, loading: ChartSkeleton });
export const AvailableBalanceChart = dynamic(() => import("./dashboard-charts").then((m) => m.AvailableBalanceChart), { ssr: false, loading: ChartSkeleton });
export const ForecastMiniChart = dynamic(() => import("./dashboard-charts").then((m) => m.ForecastMiniChart), { ssr: false, loading: ChartSkeleton });
