import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface KpiProps {
  label: string;
  value: ReactNode;
  /** Variación porcentual vs. periodo anterior ya formateada, p. ej. "+4.2%". */
  change?: string | null;
  /** Sentido de la variación y si es favorable (para el color). */
  trend?: "up" | "down" | "flat";
  favorable?: boolean | null;
  /** Interpretación financiera breve. */
  hint?: string;
  /** Definición de la fórmula (tooltip). */
  formula?: string;
  className?: string;
}

/** Indicador: valor, variación, tendencia e interpretación. Diseñado para franjas, no tarjetas sueltas. */
export function Kpi({ label, value, change, trend = "flat", favorable, hint, formula, className }: KpiProps) {
  const TrendIcon = trend === "up" ? ArrowUpRight : trend === "down" ? ArrowDownRight : ArrowRight;
  const tone = favorable === null || favorable === undefined ? "text-muted-foreground" : favorable ? "text-positive" : "text-negative";
  const labelNode = <span className="text-[12.5px] font-medium text-muted-foreground">{label}</span>;
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5 px-5 py-4", className)}>
      {formula ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" className="w-fit cursor-help text-left underline decoration-dotted decoration-muted-foreground/40 underline-offset-4">
              {labelNode}
            </button>
          </TooltipTrigger>
          <TooltipContent className="max-w-64">{formula}</TooltipContent>
        </Tooltip>
      ) : (
        labelNode
      )}
      <div className="font-heading text-[22px] leading-none font-semibold tracking-tight">{value}</div>
      <div className="flex min-h-4 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
        {change && (
          <span className={cn("inline-flex items-center gap-0.5 font-medium tabular", tone)}>
            <TrendIcon className="size-3.5" aria-hidden />
            {change}
            <span className="sr-only">{favorable ? "(favorable)" : favorable === false ? "(desfavorable)" : ""}</span>
          </span>
        )}
        {hint && <span className="text-muted-foreground">{hint}</span>}
      </div>
    </div>
  );
}

/** Franja de KPIs con divisores; se reorganiza en 2 columnas en móvil. */
export function KpiStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    // gap-px sobre fondo de borde: divisores de 1px exactos sin bordes dobles.
    <div className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-4 [&>*]:bg-card", className)}>
      {children}
    </div>
  );
}

export function Section({ title, description, actions, children, className }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-lg border bg-card", className)}>
      <header className="flex items-start justify-between gap-4 border-b px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
      <div className="p-5">{children}</div>
    </section>
  );
}
