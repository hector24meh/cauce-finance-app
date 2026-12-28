import { cn } from "@/lib/utils";

/**
 * Barra de avance con marca del "esperado a hoy" según el plan lineal:
 * la distancia entre el relleno y la marca es la desviación respecto al plan.
 */
export function GoalProgressBar({ progressPct, expectedPct, color, className }: { progressPct: number; expectedPct: number; color: string; className?: string }) {
  return (
    <div className={cn("relative h-2 rounded-full bg-secondary", className)} role="progressbar" aria-valuenow={Math.round(progressPct)} aria-valuemin={0} aria-valuemax={100} aria-label={`Avance ${progressPct.toFixed(0)} %, esperado ${expectedPct.toFixed(0)} %`}>
      <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.min(progressPct, 100)}%`, backgroundColor: color }} />
      {expectedPct > 0 && expectedPct < 100 && (
        <span className="absolute -top-1 h-4 w-0.5 rounded bg-foreground/70" style={{ left: `calc(${expectedPct}% - 1px)` }} aria-hidden title="Esperado a hoy" />
      )}
    </div>
  );
}
