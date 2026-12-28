import { CheckCircle2, CircleAlert, Lightbulb } from "lucide-react";
import type { ScoreResult } from "@/lib/finance/health-score";
import { cn } from "@/lib/utils";

export const BAND = {
  excellent: { label: "Excelente", className: "text-positive" },
  good: { label: "Buena", className: "text-positive" },
  fair: { label: "Regular", className: "text-warning" },
  weak: { label: "Débil", className: "text-negative" },
  insufficient: { label: "Datos insuficientes", className: "text-muted-foreground" },
} as const;

function fmt(value: number | null, unit: string) {
  if (value === null) return "Sin datos";
  if (unit === "×") return `${value >= 99 ? "Sin obligaciones" : `${value.toFixed(2)}×`}`;
  if (unit === "meses") return `${value.toFixed(1)} meses`;
  return `${value.toFixed(1)} ${unit}`;
}

/** Puntaje, desglose por componente, factores y recomendaciones. Server Component. */
export function HealthScoreCard({ result, compact = false }: { result: ScoreResult; compact?: boolean }) {
  const band = BAND[result.band];
  const score = result.score ?? 0;
  return (
    <div className={cn("grid gap-6", !compact && "lg:grid-cols-[280px_minmax(0,1fr)]")}>
      <div className="flex flex-col justify-center">
        <div className="flex items-end gap-2">
          <span className="font-heading text-6xl leading-none font-semibold tabular">{result.score ?? "—"}</span>
          <span className="pb-1.5 text-sm text-muted-foreground">/ 100</span>
        </div>
        <p className={cn("mt-2 text-sm font-medium", band.className)}>{band.label}</p>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-secondary" role="meter" aria-valuenow={score} aria-valuemin={0} aria-valuemax={100} aria-label="Financial Health Score">
          <div className="h-full rounded-full bg-primary" style={{ width: `${score}%` }} />
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-muted-foreground tabular"><span>0</span><span>45</span><span>65</span><span>80</span><span>100</span></div>
        <p className="mt-4 text-xs text-muted-foreground">Indicador interno de Cauce. No es una calificación crediticia ni sustituye tu historial en el buró de crédito.</p>
      </div>
      {!compact && (
        <div className="overflow-hidden rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-subtle text-xs text-muted-foreground">
              <tr><th className="px-4 py-2 text-left font-medium">Componente</th><th className="px-4 py-2 text-right font-medium">Valor</th><th className="hidden px-4 py-2 text-right font-medium sm:table-cell">Peso</th><th className="w-[34%] px-4 py-2 text-left font-medium">Puntos</th></tr>
            </thead>
            <tbody className="divide-y">
              {result.components.map((c) => (
                <tr key={c.key} title={c.description}>
                  <td className="px-4 py-2.5">{c.label}<span className="block text-xs text-muted-foreground">{c.description}</span></td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap tabular">{fmt(c.value, c.unit)}</td>
                  <td className="hidden px-4 py-2.5 text-right text-muted-foreground tabular sm:table-cell">{c.effectiveWeight ? `${c.effectiveWeight.toFixed(0)}%` : "—"}</td>
                  <td className="px-4 py-2.5">
                    {c.score === null ? <span className="text-xs text-muted-foreground">Excluido</span> : (
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary"><div className={cn("h-full rounded-full", c.score >= 70 ? "bg-primary" : c.score >= 50 ? "bg-warning" : "bg-negative")} style={{ width: `${c.score}%` }} /></div>
                        <span className="w-8 text-right text-xs tabular">{c.score.toFixed(0)}</span>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ScoreFactors({ result }: { result: ScoreResult }) {
  return (
    <div className="grid gap-6 md:grid-cols-3">
      <div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><CheckCircle2 className="size-4 text-positive" /> Factores positivos</h3>
        {result.positives.length ? <ul className="space-y-1 text-sm">{result.positives.map((c) => <li key={c.key}>{c.label} <span className="text-muted-foreground">({c.score?.toFixed(0)} pts)</span></li>)}</ul> : <p className="text-sm text-muted-foreground">Ninguno destacado todavía.</p>}
      </div>
      <div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><CircleAlert className="size-4 text-negative" /> Factores negativos</h3>
        {result.negatives.length ? <ul className="space-y-1 text-sm">{result.negatives.map((c) => <li key={c.key}>{c.label} <span className="text-muted-foreground">({c.score?.toFixed(0)} pts)</span></li>)}</ul> : <p className="text-sm text-muted-foreground">Ningún componente por debajo de 50.</p>}
        {result.missing.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Sin datos: {result.components.filter((c) => result.missing.includes(c.key)).map((c) => c.label.toLowerCase()).join(", ")}. Su peso se repartió entre los demás.</p>}
      </div>
      <div>
        <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Lightbulb className="size-4 text-warning" /> Recomendaciones</h3>
        {result.recommendations.length ? <ul className="list-disc space-y-1.5 pl-4 text-sm">{result.recommendations.map((r) => <li key={r}>{r}</li>)}</ul> : <p className="text-sm text-muted-foreground">Mantén tus hábitos actuales.</p>}
      </div>
    </div>
  );
}
