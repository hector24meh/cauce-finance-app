import { cn } from "@/lib/utils";

export interface BarListItem {
  key: string;
  label: string;
  value: number;
  valueLabel: string;
  /** Color identificador de la entidad (punto), no de la barra. */
  dotColor?: string;
  secondary?: string;
  /** 0–100+ para barras de progreso contra un límite. */
  percent?: number;
  status?: "ok" | "warning" | "over";
}

/**
 * Lista de barras horizontales en HTML: legible, accesible y sin dependencia de JS.
 * Magnitud en un solo tono; el estado (presupuesto) usa la paleta de estado + texto.
 */
export function BarList({ items, max, mode = "share" }: { items: BarListItem[]; max?: number; mode?: "share" | "progress" }) {
  const top = max ?? Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="space-y-3">
      {items.map((item) => {
        const width = mode === "progress" ? Math.min(item.percent ?? 0, 100) : (item.value / top) * 100;
        const barColor =
          item.status === "over" ? "bg-negative" : item.status === "warning" ? "bg-warning" : mode === "progress" ? "bg-primary" : "bg-chart-1";
        return (
          <li key={item.key} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="flex min-w-0 items-center gap-2">
                {item.dotColor && <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.dotColor }} aria-hidden />}
                <span className="truncate">{item.label}</span>
              </span>
              <span className="shrink-0 tabular">
                <span className="font-medium">{item.valueLabel}</span>
                {item.secondary && <span className="ml-1.5 text-xs text-muted-foreground">{item.secondary}</span>}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-secondary" role="presentation">
              <div className={cn("h-full rounded-full transition-[width] duration-500", barColor)} style={{ width: `${Math.max(width, 0.5)}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
