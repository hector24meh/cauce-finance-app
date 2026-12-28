"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveScoreConfigAction } from "@/features/settings/actions";
import { COMPONENT_META, type ScoreComponentKey, type ScoreConfig } from "@/lib/finance/health-score";

export function ScoreConfigForm({ initial }: { initial: ScoreConfig }) {
  const [config, setConfig] = useState(initial);
  const [pending, start] = useTransition();
  const keys = Object.keys(config) as ScoreComponentKey[];
  const total = keys.reduce((a, k) => a + config[k].weight, 0);
  const set = (k: ScoreComponentKey, field: "weight" | "bad" | "good", v: string) => {
    const n = Number(v);
    if (Number.isFinite(n)) setConfig((c) => ({ ...c, [k]: { ...c[k], [field]: n } }));
  };
  const run = (payload: ScoreConfig | null) => start(async () => { const r = await saveScoreConfigAction(payload); if (r.ok) toast.success(r.message); else toast.error(r.error); });
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Cada componente vale 0 puntos en el umbral “0 pts” y 100 en el umbral “100 pts”, con interpolación lineal. Los pesos se normalizan; suma actual: <span className="font-medium text-foreground tabular">{total}</span>.</p>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-subtle text-xs text-muted-foreground"><tr><th className="px-4 py-2 text-left font-medium">Componente</th><th className="px-3 py-2 text-right font-medium">Peso</th><th className="px-3 py-2 text-right font-medium">0 pts</th><th className="px-3 py-2 text-right font-medium">100 pts</th><th className="px-3 py-2 text-left font-medium">Unidad</th></tr></thead>
          <tbody className="divide-y">
            {keys.map((k) => (
              <tr key={k}>
                <td className="px-4 py-2">{COMPONENT_META[k].label}<span className="block text-xs text-muted-foreground">{COMPONENT_META[k].description}</span></td>
                {(["weight", "bad", "good"] as const).map((f) => (
                  <td key={f} className="px-3 py-2"><Input aria-label={`${COMPONENT_META[k].label}: ${f}`} inputMode="decimal" value={config[k][f]} onChange={(e) => set(k, f, e.target.value)} className="ml-auto h-8 w-20 text-right tabular" /></td>
                ))}
                <td className="px-3 py-2 text-xs text-muted-foreground">{COMPONENT_META[k].unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex gap-2">
        <Button disabled={pending} onClick={() => run(config)}>{pending && <Loader2 className="animate-spin" />} Guardar</Button>
        <Button variant="outline" disabled={pending} onClick={() => run(null)}>Restablecer valores por defecto</Button>
      </div>
    </div>
  );
}
