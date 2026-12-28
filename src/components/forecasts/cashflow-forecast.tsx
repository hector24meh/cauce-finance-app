"use client";

import { useMemo, useState, useTransition } from "react";
import { AlertTriangle, Loader2, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ChartFrame } from "@/components/charts/chart-frame";
import { SeriesChart } from "@/components/charts/series-chart";
import { deleteScenarioAction, saveScenarioAction } from "@/features/scenarios/actions";
import { parseISODate } from "@/lib/dates";
import { type Assumptions, forecastCashflow, SCENARIO_PRESETS } from "@/lib/finance/forecast";
import type { RecurrenceFrequency } from "@/lib/finance/recurrence";
import { formatDate, formatMoney, formatMonthShort, formatShortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ForecastInputsDTO } from "@/services/cashflow-service";

const HORIZONS = [
  { key: "30", label: "30 días", days: 30 },
  { key: "90", label: "90 días", days: 90 },
  { key: "180", label: "6 meses", days: 182 },
  { key: "365", label: "12 meses", days: 365 },
  { key: "1825", label: "5 años", days: 1826 },
] as const;

type ScenarioKey = keyof typeof SCENARIO_PRESETS;
const SCENARIO_COLOR: Record<ScenarioKey, string> = { optimistic: "var(--chart-3)", base: "var(--chart-1)", pessimistic: "var(--chart-2)" };
const KEYS: ScenarioKey[] = ["optimistic", "base", "pessimistic"];

type ScenarioSet = Record<ScenarioKey, Assumptions>;
const presets = (): ScenarioSet => ({ optimistic: { ...SCENARIO_PRESETS.optimistic }, base: { ...SCENARIO_PRESETS.base }, pessimistic: { ...SCENARIO_PRESETS.pessimistic } });

function AssumptionEditor({ value, onChange, color, label }: { value: Assumptions; onChange: (v: Assumptions) => void; color: string; label: string }) {
  const field = (key: keyof Assumptions, text: string, min: number, max: number, step: number, suffix: string) => (
    <div className="space-y-1.5">
      <div className="flex justify-between text-xs">
        <span className="text-muted-foreground">{text}</span>
        <span className="font-medium tabular">{value[key] > 0 && suffix === "%" && key !== "inflationPct" ? "+" : ""}{value[key]}{suffix}</span>
      </div>
      <Slider min={min} max={max} step={step} value={[value[key]]} onValueChange={([v]) => onChange({ ...value, [key]: v })} aria-label={`${label}: ${text}`} />
    </div>
  );
  return (
    <fieldset className="space-y-3 rounded-md border p-4">
      <legend className="flex items-center gap-2 px-1 text-sm font-medium"><span className="h-0 w-3 border-t-2" style={{ borderColor: color }} />{label}</legend>
      {field("incomeChangePct", "Cambio en ingresos", -50, 50, 1, "%")}
      {field("expenseChangePct", "Cambio en gastos", -50, 50, 1, "%")}
      {field("inflationPct", "Inflación anual", 0, 15, 0.5, "%")}
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1 text-xs text-muted-foreground">Ingreso extra / mes
          <Input inputMode="decimal" className="h-7 tabular" value={value.extraMonthlyIncome} onChange={(e) => onChange({ ...value, extraMonthlyIncome: Math.max(Number(e.target.value) || 0, 0) })} />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">Gasto extra / mes
          <Input inputMode="decimal" className="h-7 tabular" value={value.extraMonthlyExpense} onChange={(e) => onChange({ ...value, extraMonthlyExpense: Math.max(Number(e.target.value) || 0, 0) })} />
        </label>
      </div>
    </fieldset>
  );
}

export function CashflowForecast({ inputs, saved }: { inputs: ForecastInputsDTO; saved: { id: string; name: string; assumptions: ScenarioSet }[] }) {
  const [horizon, setHorizon] = useState<(typeof HORIZONS)[number]["key"]>("90");
  const [scenarios, setScenarios] = useState<ScenarioSet>(presets);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();
  const days = HORIZONS.find((h) => h.key === horizon)!.days;

  const results = useMemo(() => {
    const base = {
      start: parseISODate(inputs.start),
      horizonDays: days,
      startingBalance: inputs.startingBalance,
      recurring: inputs.recurring.map((r) => ({ ...r, frequency: r.frequency as RecurrenceFrequency, startDate: parseISODate(r.startDate), endDate: r.endDate ? parseISODate(r.endDate) : null })),
      variableMonthlyIncome: inputs.variableMonthlyIncome,
      variableMonthlyExpense: inputs.variableMonthlyExpense,
      events: inputs.events.map((e) => ({ ...e, date: parseISODate(e.date) })),
    };
    return Object.fromEntries(KEYS.map((k) => [k, forecastCashflow({ ...base, assumptions: scenarios[k] })])) as Record<ScenarioKey, ReturnType<typeof forecastCashflow>>;
  }, [inputs, days, scenarios]);

  // Horizontes largos se grafican por cierre de mes; cortos, por día.
  const monthly = days > 120;
  const data = monthly
    ? results.base.months.map((m, i) => ({ label: formatMonthShort(m.month), optimistic: results.optimistic.months[i].closing.toNumber(), base: m.closing.toNumber(), pessimistic: results.pessimistic.months[i].closing.toNumber() }))
    : results.base.points.map((p, i) => ({ label: formatShortDate(p.date), optimistic: results.optimistic.points[i].balance.toNumber(), base: p.balance.toNumber(), pessimistic: results.pessimistic.points[i].balance.toNumber() }));

  const risk = KEYS.map((k) => ({ k, date: results[k].firstNegativeDate })).filter((r) => r.date);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup type="single" variant="outline" value={horizon} onValueChange={(v) => v && setHorizon(v as typeof horizon)} aria-label="Horizonte de proyección">
          {HORIZONS.map((h) => <ToggleGroupItem key={h.key} value={h.key} className="px-3">{h.label}</ToggleGroupItem>)}
        </ToggleGroup>
        <p className="text-xs text-muted-foreground">
          Saldo líquido inicial {formatMoney(inputs.startingBalance)} · gasto variable base {formatMoney(inputs.variableMonthlyExpense)}/mes
        </p>
      </div>

      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-3 [&>*]:bg-card">
        {KEYS.map((k) => {
          const r = results[k];
          return (
            <div key={k} className="space-y-1 px-5 py-4">
              <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground"><span className="h-0 w-3 border-t-2" style={{ borderColor: SCENARIO_COLOR[k] }} />Escenario {SCENARIO_PRESETS[k].label.toLowerCase()}</p>
              <p className="font-heading text-xl font-semibold tabular">{formatMoney(r.endingBalance)}</p>
              <p className="text-xs text-muted-foreground tabular">
                Mínimo {formatMoney(r.minBalance)} el {formatDate(r.minDate)}
              </p>
              <p className="text-xs text-muted-foreground tabular">Entradas {formatMoney(r.totalInflow)} · salidas {formatMoney(r.totalOutflow)}</p>
            </div>
          );
        })}
      </div>

      {risk.length > 0 && (
        <p role="alert" className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            Saldo insuficiente proyectado:{" "}
            {risk.map((r, i) => <span key={r.k}>{i > 0 && "; "}escenario {SCENARIO_PRESETS[r.k].label.toLowerCase()} a partir del {formatDate(r.date!)}</span>)}.
          </span>
        </p>
      )}

      <ChartFrame
        title="Saldo líquido proyectado"
        description={monthly ? "Cierre de cada mes" : "Saldo al cierre de cada día"}
        legend={KEYS.map((k) => ({ label: SCENARIO_PRESETS[k].label, color: SCENARIO_COLOR[k], shape: k === "base" ? "line" : "dashed" }))}
        table={{ columns: ["Mes", "Optimista", "Base", "Pesimista"], rows: results.base.months.map((m, i) => [formatMonthShort(m.month), formatMoney(results.optimistic.months[i].closing), formatMoney(m.closing), formatMoney(results.pessimistic.months[i].closing)]) }}
        height={300}
      >
        <SeriesChart
          data={data}
          zeroLine
          series={[
            { key: "optimistic", label: "Optimista", color: SCENARIO_COLOR.optimistic, kind: "line", dashed: true },
            { key: "pessimistic", label: "Pesimista", color: SCENARIO_COLOR.pessimistic, kind: "line", dashed: true },
            { key: "base", label: "Base", color: SCENARIO_COLOR.base, kind: "line" },
          ]}
        />
      </ChartFrame>

      <div className="grid gap-4 lg:grid-cols-3">
        {KEYS.map((k) => (
          <AssumptionEditor key={k} label={SCENARIO_PRESETS[k].label} color={SCENARIO_COLOR[k]} value={scenarios[k]} onChange={(v) => setScenarios((s) => ({ ...s, [k]: v }))} />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input placeholder="Nombre del escenario" value={name} onChange={(e) => setName(e.target.value)} className="w-60" aria-label="Nombre del escenario" />
        <Button
          variant="outline"
          disabled={pending || name.trim().length < 2}
          onClick={() => start(async () => {
            const r = await saveScenarioAction({ name, kind: "CASHFLOW", assumptions: scenarios });
            if (r.ok) { toast.success(r.message); setName(""); } else toast.error(r.error);
          })}
        >
          {pending ? <Loader2 className="animate-spin" /> : <Save />} Guardar supuestos
        </Button>
        <Button variant="ghost" onClick={() => setScenarios(presets())}>Restablecer</Button>
        {saved.length > 0 && <span className="ml-2 text-xs text-muted-foreground">Guardados:</span>}
        {saved.map((s) => (
          <span key={s.id} className="inline-flex items-center rounded-md border text-xs">
            <button type="button" className="px-2 py-1 hover:bg-accent" onClick={() => setScenarios(s.assumptions)}>{s.name}</button>
            <button type="button" aria-label={`Eliminar ${s.name}`} className="border-l px-1.5 py-1 text-muted-foreground hover:text-negative" onClick={() => start(async () => { const r = await deleteScenarioAction(s.id); if (r.ok) toast.success(r.message); else toast.error(r.error); })}>
              <Trash2 className="size-3" />
            </button>
          </span>
        ))}
      </div>

      <section className="overflow-hidden rounded-lg border bg-card">
        <header className="border-b px-5 py-3.5"><h2 className="text-[14px] font-semibold">Detalle mensual · escenario base</h2></header>
        <div className="max-h-96 overflow-auto">
          <Table>
            <TableHeader className="sticky top-0 bg-card">
              <TableRow className="hover:bg-transparent"><TableHead className="pl-5">Mes</TableHead><TableHead className="text-right">Saldo inicial</TableHead><TableHead className="text-right">Entradas</TableHead><TableHead className="text-right">Salidas</TableHead><TableHead className="pr-5 text-right">Saldo final</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {results.base.months.map((m) => (
                <TableRow key={m.month}>
                  <TableCell className="pl-5">{formatMonthShort(m.month)}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(m.opening)}</TableCell>
                  <TableCell className="text-right tabular text-positive">{formatMoney(m.inflow)}</TableCell>
                  <TableCell className="text-right tabular">{formatMoney(m.outflow)}</TableCell>
                  <TableCell className={cn("pr-5 text-right font-medium tabular", m.closing.isNegative() && "text-negative")}>{formatMoney(m.closing)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}
