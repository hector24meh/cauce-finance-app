"use client";

import { useMemo, useState } from "react";
import { ChartFrame } from "@/components/charts/chart-frame";
import { SeriesChart } from "@/components/charts/series-chart";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FormRow } from "@/components/shared/form-row";
import { amortizationSchedule, simulatePayoffStrategy, type Frequency } from "@/lib/finance/amortization";
import { diffCalendarMonths, parseISODate } from "@/lib/dates";
import { formatDate, formatMoney, formatMonthShort, formatShortDate } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { cn } from "@/lib/utils";

function Metric({ label, base, sim, format, lowerIsBetter = true }: { label: string; base: string; sim: string; format?: (v: string) => string; lowerIsBetter?: boolean }) {
  const f = format ?? ((v: string) => v);
  const diff = toDecimal(sim).minus(base);
  const good = lowerIsBetter ? diff.isNegative() : diff.greaterThan(0);
  return (
    <div className="space-y-1 px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-heading text-lg font-semibold tabular">{f(sim)}</p>
      <p className="text-xs tabular text-muted-foreground">
        Actual {f(base)}
        {!diff.isZero() && <span className={cn("ml-1 font-medium", good ? "text-positive" : "text-negative")}>({diff.greaterThan(0) ? "+" : "−"}{f(diff.abs().toString())})</span>}
      </p>
    </div>
  );
}

const sanitize = (v: string) => (/^\d{0,12}(\.\d{0,2})?$/.test(v) ? v : null);

export function DebtSimulator({ outstanding, annualRatePct, frequency, remainingPeriods, payment, nextPaymentDate }: { outstanding: string; annualRatePct: string; frequency: Frequency; remainingPeriods: number; payment: string; nextPaymentDate: string }) {
  const [extraOnce, setExtraOnce] = useState("20000");
  const [extraAt, setExtraAt] = useState(1);
  const [extraMonthly, setExtraMonthly] = useState("0");
  const [strategy, setStrategy] = useState<"term" | "payment">("term");
  const first = parseISODate(nextPaymentDate);

  const { base, sim } = useMemo(() => {
    const common = { principal: outstanding, annualRatePct, frequency, periods: remainingPeriods, payment, firstPaymentDate: first };
    const base = amortizationSchedule(common);
    const sim = amortizationSchedule({
      ...common,
      extraPayments: toDecimal(extraOnce || "0").greaterThan(0) ? { [extraAt]: extraOnce } : undefined,
      recurringExtra: extraMonthly || "0",
      strategy,
    });
    return { base, sim };
  }, [outstanding, annualRatePct, frequency, remainingPeriods, payment, first.getTime(), extraOnce, extraAt, extraMonthly, strategy]); // eslint-disable-line react-hooks/exhaustive-deps

  const data = base.rows.map((r, i) => ({ label: formatShortDate(r.date.toISOString().slice(0, 10)), base: r.balance.toNumber(), sim: sim.rows[i]?.balance.toNumber() ?? 0 }));
  const lastSimPayment = sim.rows.find((r) => r.period > Math.max(extraAt, 1))?.payment ?? sim.rows.at(-1)?.payment;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-4">
        <FormRow label="Abono extraordinario único" htmlFor="sim-once">
          <Input id="sim-once" inputMode="decimal" className="tabular" value={extraOnce} onChange={(e) => { const v = sanitize(e.target.value); if (v !== null) setExtraOnce(v); }} />
        </FormRow>
        <FormRow label={`Aplicarlo en el pago #${extraAt}`} htmlFor="sim-at">
          <Slider id="sim-at" min={1} max={Math.max(remainingPeriods, 1)} step={1} value={[extraAt]} onValueChange={([v]) => setExtraAt(v)} className="py-2.5" aria-label="Número de pago en que se aplica el abono" />
        </FormRow>
        <FormRow label="Abono adicional en cada pago" htmlFor="sim-monthly">
          <Input id="sim-monthly" inputMode="decimal" className="tabular" value={extraMonthly} onChange={(e) => { const v = sanitize(e.target.value); if (v !== null) setExtraMonthly(v); }} />
        </FormRow>
        <FormRow label="Al abonar, reducir" htmlFor="sim-strategy">
          <ToggleGroup id="sim-strategy" type="single" variant="outline" value={strategy} onValueChange={(v) => v && setStrategy(v as "term" | "payment")} className="w-full">
            <ToggleGroupItem value="term" className="flex-1">Plazo</ToggleGroupItem>
            <ToggleGroupItem value="payment" className="flex-1">Mensualidad</ToggleGroupItem>
          </ToggleGroup>
        </FormRow>
      </div>
      <div className="grid grid-cols-2 divide-x divide-y overflow-hidden rounded-md border lg:grid-cols-4 lg:divide-y-0">
        <Metric label="Intereses por pagar" base={base.totalInterest.toFixed(2)} sim={sim.totalInterest.toFixed(2)} format={(v) => formatMoney(v)} />
        <Metric label="Pagos restantes" base={String(base.periods)} sim={String(sim.periods)} />
        <Metric label={strategy === "payment" ? "Nueva mensualidad" : "Mensualidad"} base={toDecimal(payment).toFixed(2)} sim={(lastSimPayment ?? toDecimal(payment)).toFixed(2)} format={(v) => formatMoney(v)} />
        <div className="space-y-1 px-4 py-3">
          <p className="text-xs text-muted-foreground">Fecha de liquidación</p>
          <p className="font-heading text-lg font-semibold tabular">{sim.payoffDate ? formatDate(sim.payoffDate) : "—"}</p>
          <p className="text-xs text-muted-foreground">
            Actual {base.payoffDate ? formatDate(base.payoffDate) : "—"}
            {base.payoffDate && sim.payoffDate && <span className="ml-1 font-medium text-positive">{diffCalendarMonths(sim.payoffDate, base.payoffDate) > 0 ? `(${diffCalendarMonths(sim.payoffDate, base.payoffDate)} meses antes)` : ""}</span>}
          </p>
        </div>
      </div>
      {sim.negativeAmortization && <p className="text-sm text-negative">El pago no cubre los intereses: la deuda no se amortiza.</p>}
      <ChartFrame
        title="Saldo pendiente: actual vs. simulado"
        legend={[{ label: "Plan actual", color: "var(--chart-axis)", shape: "dashed" }, { label: "Simulado", color: "var(--chart-3)" }]}
        table={{ columns: ["Pago", "Actual", "Simulado"], rows: base.rows.filter((_, i) => i % 3 === 0).map((r) => [String(r.period), formatMoney(r.balance), formatMoney(sim.rows[r.period - 1]?.balance ?? 0)]) }}
        height={240}
      >
        <SeriesChart data={data} series={[{ key: "base", label: "Plan actual", color: "var(--chart-axis)", kind: "line", dashed: true }, { key: "sim", label: "Simulado", color: "var(--chart-3)", kind: "area" }]} />
      </ChartFrame>
    </div>
  );
}

export interface StrategyDebt {
  id: string;
  name: string;
  balance: string;
  annualRatePct: string;
  minimumPayment: string;
}

export function StrategyComparison({ debts, suggestedBudget }: { debts: StrategyDebt[]; suggestedBudget: string }) {
  const minimum = debts.reduce((acc, d) => acc.plus(d.minimumPayment), toDecimal(0));
  const [budget, setBudget] = useState(Math.max(Number(suggestedBudget), minimum.toNumber()));
  const sliderMax = Math.ceil(minimum.times(3).toNumber() / 500) * 500 || 10000;
  const results = useMemo(() => ({ snowball: simulatePayoffStrategy(debts, budget.toFixed(2), "snowball"), avalanche: simulatePayoffStrategy(debts, budget.toFixed(2), "avalanche") }), [debts, budget]);
  const length = Math.max(results.snowball.timeline.length, results.avalanche.timeline.length);
  const start = new Date();
  const data = Array.from({ length }, (_, i) => {
    const d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i + 1, 1));
    return { label: formatMonthShort(d.toISOString().slice(0, 7)), snowball: results.snowball.timeline[i]?.toNumber() ?? 0, avalanche: results.avalanche.timeline[i]?.toNumber() ?? 0 };
  });
  const savings = results.snowball.totalInterest.minus(results.avalanche.totalInterest);

  return (
    <div className="space-y-5">
      <FormRow label={`Presupuesto mensual para deudas: ${formatMoney(budget)}`} htmlFor="strat-budget" hint={`Mínimo requerido: ${formatMoney(minimum)}. Todo excedente se destina a la deuda objetivo.`}>
        <Slider id="strat-budget" min={Math.floor(minimum.toNumber())} max={sliderMax} step={100} value={[budget]} onValueChange={([v]) => setBudget(v)} className="py-2.5" aria-label="Presupuesto mensual para deudas" />
      </FormRow>
      <div className="grid gap-4 md:grid-cols-2">
        {(["avalanche", "snowball"] as const).map((k) => {
          const r = results[k];
          return (
            <div key={k} className="rounded-md border p-4">
              <p className="text-sm font-semibold">{k === "avalanche" ? "Avalancha (mayor tasa primero)" : "Bola de nieve (menor saldo primero)"}</p>
              {!r.feasible ? (
                <p className="mt-2 text-sm text-negative">El presupuesto no alcanza para liquidar las deudas.</p>
              ) : (
                <>
                  <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                    <div><dt className="text-xs text-muted-foreground">Meses para liquidar</dt><dd className="font-medium tabular">{r.months}</dd></div>
                    <div><dt className="text-xs text-muted-foreground">Intereses totales</dt><dd className="font-medium tabular">{formatMoney(r.totalInterest)}</dd></div>
                  </dl>
                  <ol className="mt-3 space-y-1 text-xs text-muted-foreground">
                    {r.payoffOrder.map((p, i) => <li key={p.id} className="tabular">{i + 1}. {p.name} — mes {p.month}</li>)}
                  </ol>
                </>
              )}
            </div>
          );
        })}
      </div>
      {results.avalanche.feasible && results.snowball.feasible && (
        <p className="text-sm text-muted-foreground">
          {savings.greaterThan(0)
            ? <>La avalancha ahorra <span className="font-medium text-foreground tabular">{formatMoney(savings)}</span> en intereses; la bola de nieve da victorias tempranas al cerrar antes las deudas pequeñas.</>
            : "Ambas estrategias cuestan lo mismo con estas deudas."}
        </p>
      )}
      <ChartFrame
        title="Deuda total restante por estrategia"
        legend={[{ label: "Avalancha", color: "var(--chart-1)" }, { label: "Bola de nieve", color: "var(--chart-2)", shape: "dashed" }]}
        table={{ columns: ["Mes", "Avalancha", "Bola de nieve"], rows: data.map((d) => [d.label, formatMoney(d.avalanche), formatMoney(d.snowball)]) }}
        height={220}
      >
        <SeriesChart data={data} series={[{ key: "avalanche", label: "Avalancha", color: "var(--chart-1)", kind: "line" }, { key: "snowball", label: "Bola de nieve", color: "var(--chart-2)", kind: "line", dashed: true }]} />
      </ChartFrame>
    </div>
  );
}
