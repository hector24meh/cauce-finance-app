"use client";

import { useState, type ReactNode } from "react";
import { BarChart3, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export interface LegendItem {
  label: string;
  color: string;
  shape?: "line" | "rect" | "dashed";
}

export interface TableView {
  columns: string[];
  rows: (string | number)[][];
}

/**
 * Marco común de gráficas: título, leyenda (siempre con ≥ 2 series) y alternancia a
 * vista de tabla — la identidad de las series nunca depende sólo del color.
 */
export function ChartFrame({
  title,
  description,
  legend,
  table,
  actions,
  children,
  height = 260,
}: {
  title: string;
  description?: ReactNode;
  legend?: LegendItem[];
  table?: TableView;
  actions?: ReactNode;
  children: ReactNode;
  height?: number;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <section className="flex min-w-0 flex-col rounded-lg border bg-card">
      <header className="flex items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {actions}
          {table && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setShowTable((s) => !s)}
              aria-pressed={showTable}
              aria-label={showTable ? "Ver gráfica" : "Ver como tabla"}
            >
              {showTable ? <BarChart3 /> : <Table2 />}
            </Button>
          )}
        </div>
      </header>
      {legend && legend.length > 1 && !showTable && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 px-5 pt-3 text-xs text-muted-foreground">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5">
              {l.shape === "rect" ? (
                <span className="size-2.5 rounded-[2px]" style={{ backgroundColor: l.color }} aria-hidden />
              ) : (
                <span
                  className="h-0 w-3.5 border-t-2"
                  style={{ borderColor: l.color, borderStyle: l.shape === "dashed" ? "dashed" : "solid" }}
                  aria-hidden
                />
              )}
              {l.label}
            </li>
          ))}
        </ul>
      )}
      <div className="min-w-0 flex-1 px-2 pt-2 pb-3">
        {showTable && table ? (
          <div className="max-h-[320px] overflow-auto px-3">
            <Table>
              <TableHeader>
                <TableRow>
                  {table.columns.map((c, i) => (
                    <TableHead key={c} className={i > 0 ? "text-right" : ""}>{c}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {table.rows.map((r, i) => (
                  <TableRow key={i}>
                    {r.map((v, j) => (
                      <TableCell key={j} className={j > 0 ? "text-right tabular" : ""}>{v}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <div style={{ height }} className="w-full">{children}</div>
        )}
      </div>
    </section>
  );
}
