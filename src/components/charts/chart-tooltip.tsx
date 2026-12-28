"use client";

/** Tooltip con el valor como elemento principal y la serie como etiqueta secundaria (clave de línea). */
export interface TooltipRow {
  label: string;
  value: string;
  color: string;
}

export function ChartTooltipContent({ title, rows, footer }: { title: string; rows: TooltipRow[]; footer?: string }) {
  return (
    <div className="min-w-44 rounded-md border bg-popover px-3 py-2.5 text-xs shadow-md">
      <p className="mb-1.5 font-medium text-muted-foreground">{title}</p>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="h-0 w-3 border-t-2" style={{ borderColor: r.color }} aria-hidden />
              {r.label}
            </span>
            <span className="font-semibold text-foreground tabular">{r.value}</span>
          </li>
        ))}
      </ul>
      {footer && <p className="mt-1.5 border-t pt-1.5 text-muted-foreground">{footer}</p>}
    </div>
  );
}
