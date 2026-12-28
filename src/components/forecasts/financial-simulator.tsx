"use client";

import { useMemo, useState, useTransition, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, Loader2, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChartFrame } from "@/components/charts/chart-frame";
import { SeriesChart } from "@/components/charts/series-chart";
import { SelectField } from "@/components/shared/select-field";
import { saveScenarioAction } from "@/features/scenarios/actions";
import { addMonths, parseISODate } from "@/lib/dates";
import { amortizationSchedule } from "@/lib/finance/amortization";
import { monthsToTarget, projectSavings } from "@/lib/finance/forecast";
import { formatDate, formatMoney } from "@/lib/format";
import { Decimal, toDecimal } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { SimulationBaseline } from "@/services/simulation-service";

// ───────────── Controles reutilizables ─────────────

function Control({ label, value, onChange, min, max, step, format }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number; format: (v: number) => string }) {
  const id = label.replace(/\W+/g, "-").toLowerCase();
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm text-muted-foreground">{label}</label>
        <Input id={id} inputMode="decimal" value={value} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.min(Math.max(v, min), max)); }} className="h-7 w-28 text-right tabular" />
      </div>
      <Slider min={min} max={max} step={step} value={[value]} onValueChange={([v]) => onChange(v)} aria-label={label} />
      <p className="text-right text-xs text-muted-foreground tabular">{format(value)}</p>
    </div>
  );
}

function Compare({ label, current, simulated, format = (v: Decimal) => formatMoney(v), higherIsBetter = true }: { label: string; current: Decimal; simulated: Decimal; format?: (v: Decimal) => string; higherIsBetter?: boolean }) {
  const diff = simulated.minus(current);
  const good = diff.isZero() ? null : diff.greaterThan(0) === higherIsBetter;
  return (
    <div className="space-y-1 px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-heading text-lg font-semibold tabular">{format(simulated)}</p>
      <p className="text-xs text-muted-foreground tabular">Actual {format(current)} {!diff.isZero() && <span className={cn("font-medium", good ? "text-positive" : "text-negative")}>({diff.greaterThan(0) ? "+" : "−"}{format(diff.abs())})</span>}</p>
    </div>
  );
}

function Verdict({ tone, children }: { tone: "ok" | "warn" | "bad"; children: ReactNode }) {
  const Icon = tone === "ok" ? CheckCircle2 : tone === "warn" ? TriangleAlert : CircleAlert;
  return (
    <p role="status" className={cn("flex items-start gap-2 rounded-md border px-4 py-3 text-sm", tone === "ok" ? "border-primary/30 bg-primary/5" : tone === "warn" ? "border-warning/40 bg-warning/10" : "border-negative/40 bg-negative/10")}>
      <Icon className={cn("mt-0.5 size-4 shrink-0", tone === "ok" ? "text-positive" : tone === "warn" ? "text-warning" : "text-negative")} /> <span>{children}</span>
    </p>
  );
}

const pct = (v: number) => `${v > 0 ? "+" : ""}${v}%`;
const money = (v: number) => formatMoney(v);
const months = (n: number | null) => (n === null ? "No se alcanza" : n < 12 ? `${n} meses` : `${Math.floor(n / 12)} años${n % 12 ? ` ${n % 12} meses` : ""}`);

// ───────────── Simulador ─────────────

export function FinancialSimulator({ base, today }: { base: SimulationBaseline; today: string }) {
  const income = toDecimal(base.monthlyIncome);
  const expense = toDecimal(base.monthlyExpense);
  const principal = toDecimal(base.monthlyPrincipal);
  const currentSaving = income.minus(expense).minus(principal);
  const liquid = toDecimal(base.liquidAssets);
  const start = parseISODate(today);

  // Escenario general (ahorro a N años, cambios en gasto e ingreso)
  const [incomeChange, setIncomeChange] = useState(0);
  const [expenseChange, setExpenseChange] = useState(-15);
  const [years, setYears] = useState(5);
  const [annualReturn, setAnnualReturn] = useState(9);
  const general = useMemo(() => {
    const simIncome = income.times(1 + incomeChange / 100);
    const simExpense = expense.times(1 + expenseChange / 100);
    const simSaving = simIncome.minus(simExpense).minus(principal);
    const n = years * 12;
    const cur = projectSavings(currentSaving, n, annualReturn);
    const sim = projectSavings(simSaving, n, annualReturn);
    return { simIncome, simExpense, simSaving, cur, sim, n };
  }, [income, expense, principal, currentSaving, incomeChange, expenseChange, years, annualReturn]);
  const generalData = general.cur.map((v, i) => ({ label: `${Math.floor((i + 1) / 12)}a ${(i + 1) % 12}m`, current: v.toNumber(), simulated: general.sim[i].toNumber() })).filter((_, i) => (i + 1) % 3 === 0);

  // Liquidar deuda
  const [debtId, setDebtId] = useState<string | null>(base.debts[0]?.id ?? null);
  const [extra, setExtra] = useState(2000);
  const debt = base.debts.find((d) => d.id === debtId);
  const payoff = useMemo(() => {
    if (!debt) return null;
    const common = { principal: debt.outstanding, annualRatePct: debt.rate, frequency: debt.frequency, periods: debt.remainingPeriods, payment: debt.payment, firstPaymentDate: parseISODate(debt.nextPaymentDate) };
    return { base: amortizationSchedule(common), sim: amortizationSchedule({ ...common, recurringExtra: extra, strategy: "term" }) };
  }, [debt, extra]);

  // Comprar casa
  const [price, setPrice] = useState(2_500_000);
  const [downPct, setDownPct] = useState(20);
  const [costsPct, setCostsPct] = useState(6);
  const [houseYears, setHouseYears] = useState(4);
  const [houseReturn, setHouseReturn] = useState(9);
  const [houseSaved, setHouseSaved] = useState(Math.round(Number(base.investments)));
  const house = useMemo(() => {
    const target = new Decimal(price).times(downPct + costsPct).dividedBy(100);
    const n = houseYears * 12;
    const r = new Decimal(houseReturn).dividedBy(1200);
    const fv = new Decimal(houseSaved).times(r.plus(1).pow(n));
    const remaining = Decimal.max(target.minus(fv), 0);
    // Aportación mensual necesaria: valor futuro de una anualidad.
    const factor = r.isZero() ? new Decimal(n) : r.plus(1).pow(n).minus(1).dividedBy(r);
    const required = remaining.dividedBy(factor).toDecimalPlaces(2);
    const atCurrentPace = monthsToTarget(target, Decimal.max(currentSaving, 0), houseReturn, houseSaved);
    return { target, required, atCurrentPace };
  }, [price, downPct, costsPct, houseYears, houseReturn, houseSaved, currentSaving]);

  // Nueva mensualidad
  const [newPayment, setNewPayment] = useState(4500);
  const dsrNow = income.isZero() ? null : toDecimal(base.debtPayments).dividedBy(income).times(100);
  const dsrNew = income.isZero() ? null : toDecimal(base.debtPayments).plus(newPayment).dividedBy(income).times(100);
  const freeAfter = currentSaving.minus(newPayment);

  // Compra extraordinaria
  const [purchase, setPurchase] = useState(25000);
  const [purchaseMonths, setPurchaseMonths] = useState(0);
  const essential = toDecimal(base.essentialExpense);
  const coverageNow = essential.isZero() ? null : liquid.dividedBy(essential);
  const upfront = purchaseMonths === 0 ? new Decimal(purchase) : new Decimal(0);
  const monthlyCost = purchaseMonths === 0 ? new Decimal(0) : new Decimal(purchase).dividedBy(purchaseMonths);
  const coverageAfter = essential.isZero() ? null : liquid.minus(upfront).dividedBy(essential);
  const delayMonths = currentSaving.greaterThan(0) ? new Decimal(purchase).dividedBy(currentSaving).toNumber() : null;

  // Pérdida de ingresos
  const [lostPct, setLostPct] = useState(100);
  const [cutPct, setCutPct] = useState(15);
  const lostIncome = income.times(1 - lostPct / 100);
  const burn = expense.times(1 - cutPct / 100).plus(principal).minus(lostIncome);
  const runway = burn.lte(0) ? null : liquid.dividedBy(burn);

  const [pending, start2] = useTransition();
  const [name, setName] = useState("");

  return (
    <Tabs defaultValue="general">
      <TabsList className="mb-5 flex h-auto flex-wrap justify-start">
        <TabsTrigger value="general">Ahorro y gastos</TabsTrigger>
        <TabsTrigger value="debt" disabled={base.debts.length === 0}>Liquidar deuda</TabsTrigger>
        <TabsTrigger value="house">Comprar casa</TabsTrigger>
        <TabsTrigger value="payment">Nueva mensualidad</TabsTrigger>
        <TabsTrigger value="purchase">Compra extraordinaria</TabsTrigger>
        <TabsTrigger value="income">Pérdida de ingreso</TabsTrigger>
      </TabsList>

      <TabsContent value="general" className="space-y-5">
        <p className="text-sm text-muted-foreground">¿Cuánto podría ahorrar en {years} años? ¿Qué pasa si reduzco mis gastos o aumento mis ingresos? Ahorro mensual actual: <span className="font-medium text-foreground tabular">{formatMoney(currentSaving)}</span> (ingreso regular − gasto − capital de deudas, promedio de {base.months} meses).</p>
        <div className="grid gap-6 md:grid-cols-4">
          <Control label="Cambio en ingresos (%)" value={incomeChange} onChange={setIncomeChange} min={-50} max={100} step={1} format={pct} />
          <Control label="Cambio en gastos (%)" value={expenseChange} onChange={setExpenseChange} min={-50} max={50} step={1} format={pct} />
          <Control label="Horizonte (años)" value={years} onChange={setYears} min={1} max={30} step={1} format={(v) => `${v} años`} />
          <Control label="Rendimiento anual (%)" value={annualReturn} onChange={setAnnualReturn} min={0} max={15} step={0.5} format={(v) => `${v}% anual`} />
        </div>
        <div className="grid grid-cols-2 divide-x divide-y overflow-hidden rounded-md border lg:grid-cols-4 lg:divide-y-0">
          <Compare label="Ahorro mensual" current={currentSaving} simulated={general.simSaving} />
          <Compare label="Tasa de ahorro" current={income.isZero() ? new Decimal(0) : currentSaving.dividedBy(income).times(100)} simulated={general.simIncome.isZero() ? new Decimal(0) : general.simSaving.dividedBy(general.simIncome).times(100)} format={(v) => `${v.toFixed(1)}%`} />
          <Compare label="Gasto mensual" current={expense} simulated={general.simExpense} higherIsBetter={false} />
          <Compare label={`Acumulado en ${years} años`} current={general.cur.at(-1) ?? new Decimal(0)} simulated={general.sim.at(-1) ?? new Decimal(0)} />
        </div>
        <ChartFrame title="Ahorro acumulado" legend={[{ label: "Actual", color: "var(--chart-axis)", shape: "dashed" }, { label: "Simulado", color: "var(--chart-3)" }]} table={{ columns: ["Periodo", "Actual", "Simulado"], rows: generalData.map((d) => [d.label, money(d.current), money(d.simulated)]) }} height={240}>
          <SeriesChart data={generalData} series={[{ key: "current", label: "Actual", color: "var(--chart-axis)", kind: "line", dashed: true }, { key: "simulated", label: "Simulado", color: "var(--chart-3)", kind: "area" }]} />
        </ChartFrame>
        <div className="flex flex-wrap gap-2">
          <Input placeholder="Nombre del escenario" value={name} onChange={(e) => setName(e.target.value)} className="w-60" aria-label="Nombre del escenario" />
          <Button variant="outline" disabled={pending || name.trim().length < 2} onClick={() => start2(async () => {
            const r = await saveScenarioAction({ name, kind: "SIMULATION", assumptions: { incomeChange, expenseChange, years, annualReturn } });
            if (r.ok) { toast.success(r.message); setName(""); } else toast.error(r.error);
          })}>{pending ? <Loader2 className="animate-spin" /> : <Save />} Guardar escenario</Button>
        </div>
      </TabsContent>

      <TabsContent value="debt" className="space-y-5">
        <p className="text-sm text-muted-foreground">¿Cuánto tardaría en liquidar mi deuda si abono un extra cada mes?</p>
        <div className="grid gap-6 md:grid-cols-3">
          <div className="space-y-2"><span className="text-sm text-muted-foreground">Deuda</span><SelectField id="sim-debt" aria-label="Deuda" value={debtId} onChange={setDebtId} options={base.debts.map((d) => ({ value: d.id, label: d.name }))} /></div>
          <Control label="Abono extra por pago" value={extra} onChange={setExtra} min={0} max={30000} step={250} format={money} />
        </div>
        {payoff && debt && (
          <>
            <div className="grid grid-cols-2 divide-x divide-y overflow-hidden rounded-md border lg:grid-cols-4 lg:divide-y-0">
              <Compare label="Pagos restantes" current={new Decimal(payoff.base.periods)} simulated={new Decimal(payoff.sim.periods)} format={(v) => v.toFixed(0)} higherIsBetter={false} />
              <Compare label="Intereses por pagar" current={payoff.base.totalInterest} simulated={payoff.sim.totalInterest} higherIsBetter={false} />
              <div className="space-y-1 px-4 py-3"><p className="text-xs text-muted-foreground">Liquidación</p><p className="font-heading text-lg font-semibold">{payoff.sim.payoffDate ? formatDate(payoff.sim.payoffDate) : "—"}</p><p className="text-xs text-muted-foreground">Actual {payoff.base.payoffDate ? formatDate(payoff.base.payoffDate) : "—"}</p></div>
              <Compare label="Pago total por periodo" current={toDecimal(debt.payment)} simulated={toDecimal(debt.payment).plus(extra)} higherIsBetter={false} />
            </div>
            {extra > Number(currentSaving.toFixed(0)) && <Verdict tone="warn">El abono extra supera tu ahorro mensual actual ({formatMoney(currentSaving)}); tendrías que reducir gastos para sostenerlo.</Verdict>}
          </>
        )}
      </TabsContent>

      <TabsContent value="house" className="space-y-5">
        <p className="text-sm text-muted-foreground">¿Cuánto necesito ahorrar para el enganche y gastos de escrituración de una casa?</p>
        <div className="grid gap-6 md:grid-cols-3">
          <Control label="Precio de la vivienda" value={price} onChange={setPrice} min={300000} max={10000000} step={50000} format={money} />
          <Control label="Enganche (%)" value={downPct} onChange={setDownPct} min={5} max={50} step={1} format={(v) => `${v}%`} />
          <Control label="Gastos notariales y escrituración (%)" value={costsPct} onChange={setCostsPct} min={0} max={10} step={0.5} format={(v) => `${v}%`} />
          <Control label="Plazo para comprar (años)" value={houseYears} onChange={setHouseYears} min={1} max={15} step={1} format={(v) => `${v} años`} />
          <Control label="Ahorro inicial destinado" value={houseSaved} onChange={setHouseSaved} min={0} max={5000000} step={5000} format={money} />
          <Control label="Rendimiento anual (%)" value={houseReturn} onChange={setHouseReturn} min={0} max={15} step={0.5} format={(v) => `${v}%`} />
        </div>
        <div className="grid grid-cols-1 divide-y overflow-hidden rounded-md border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-4 py-3"><p className="text-xs text-muted-foreground">Monto necesario</p><p className="font-heading text-lg font-semibold tabular">{formatMoney(house.target)}</p></div>
          <div className="px-4 py-3"><p className="text-xs text-muted-foreground">Ahorro mensual necesario</p><p className="font-heading text-lg font-semibold tabular">{formatMoney(house.required)}</p></div>
          <div className="px-4 py-3"><p className="text-xs text-muted-foreground">Al ritmo actual ({formatMoney(currentSaving)}/mes)</p><p className="font-heading text-lg font-semibold">{months(house.atCurrentPace)}</p></div>
        </div>
        <Verdict tone={house.required.lte(currentSaving) ? "ok" : house.required.lte(currentSaving.times(1.5)) ? "warn" : "bad"}>
          {house.required.lte(currentSaving) ? "Tu ahorro mensual actual alcanza para la meta en el plazo elegido." : `Te faltan ${formatMoney(house.required.minus(currentSaving))} al mes. Amplía el plazo, reduce el precio o aumenta tu ahorro.`}
        </Verdict>
      </TabsContent>

      <TabsContent value="payment" className="space-y-5">
        <p className="text-sm text-muted-foreground">¿Puedo asumir una nueva mensualidad (auto, crédito personal, MSI largos)?</p>
        <div className="max-w-md"><Control label="Nueva mensualidad" value={newPayment} onChange={setNewPayment} min={0} max={40000} step={100} format={money} /></div>
        <div className="grid grid-cols-1 divide-y overflow-hidden rounded-md border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <Compare label="Servicio de deuda (% del ingreso)" current={dsrNow ?? new Decimal(0)} simulated={dsrNew ?? new Decimal(0)} format={(v) => `${v.toFixed(1)}%`} higherIsBetter={false} />
          <Compare label="Ahorro mensual restante" current={currentSaving} simulated={freeAfter} />
          <div className="px-4 py-3"><p className="text-xs text-muted-foreground">Ingreso regular</p><p className="font-heading text-lg font-semibold tabular">{formatMoney(income)}</p></div>
        </div>
        <Verdict tone={freeAfter.isNegative() || (dsrNew && dsrNew.greaterThan(40)) ? "bad" : dsrNew && dsrNew.greaterThan(30) ? "warn" : "ok"}>
          {freeAfter.isNegative()
            ? `No es sostenible: gastarías ${formatMoney(freeAfter.negated())} más de lo que ingresas cada mes.`
            : dsrNew && dsrNew.greaterThan(40)
              ? "Riesgoso: tu servicio de deuda superaría 40 % del ingreso (los bancos suelen limitarlo a 30–40 %)."
              : dsrNew && dsrNew.greaterThan(30)
                ? "Posible pero ajustado: superarías el 30 % recomendado de servicio de deuda."
                : "Asumible: tu servicio de deuda se mantiene por debajo de 30 % y conservas capacidad de ahorro."}
        </Verdict>
      </TabsContent>

      <TabsContent value="purchase" className="space-y-5">
        <p className="text-sm text-muted-foreground">¿Qué impacto tendría una compra extraordinaria?</p>
        <div className="grid gap-6 md:grid-cols-2">
          <Control label="Monto de la compra" value={purchase} onChange={setPurchase} min={1000} max={500000} step={1000} format={money} />
          <Control label="Meses sin intereses (0 = contado)" value={purchaseMonths} onChange={setPurchaseMonths} min={0} max={24} step={3} format={(v) => (v === 0 ? "De contado" : `${v} MSI`)} />
        </div>
        <div className="grid grid-cols-1 divide-y overflow-hidden rounded-md border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <Compare label="Cobertura de gastos esenciales (meses)" current={coverageNow ?? new Decimal(0)} simulated={coverageAfter ?? new Decimal(0)} format={(v) => v.toFixed(1)} />
          <Compare label="Ahorro mensual" current={currentSaving} simulated={currentSaving.minus(monthlyCost)} />
          <div className="px-4 py-3"><p className="text-xs text-muted-foreground">Equivale a</p><p className="font-heading text-lg font-semibold">{delayMonths === null ? "—" : `${delayMonths.toFixed(1)} meses de ahorro`}</p></div>
        </div>
        <Verdict tone={coverageAfter && coverageAfter.lt(3) ? "warn" : "ok"}>
          {purchaseMonths > 0
            ? `A ${purchaseMonths} MSI pagarías ${formatMoney(monthlyCost)} al mes hasta ${formatDate(addMonths(start, purchaseMonths))}. El gasto se registra completo en el mes de compra.`
            : coverageAfter && coverageAfter.lt(3)
              ? "Pagar de contado dejaría tu liquidez por debajo de 3 meses de gastos esenciales."
              : "Tu liquidez seguiría cubriendo al menos 3 meses de gastos esenciales."}
        </Verdict>
      </TabsContent>

      <TabsContent value="income" className="space-y-5">
        <p className="text-sm text-muted-foreground">¿Qué sucede si pierdo una fuente de ingresos? ¿Cuántos meses me sostiene mi liquidez?</p>
        <div className="grid gap-6 md:grid-cols-2">
          <Control label="Ingreso perdido (%)" value={lostPct} onChange={setLostPct} min={0} max={100} step={5} format={(v) => `${v}% · quedan ${formatMoney(income.times(1 - v / 100))}/mes`} />
          <Control label="Recorte de gastos que harías (%)" value={cutPct} onChange={setCutPct} min={0} max={60} step={5} format={(v) => `${v}%`} />
        </div>
        <div className="grid grid-cols-1 divide-y overflow-hidden rounded-md border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="px-4 py-3"><p className="text-xs text-muted-foreground">Déficit mensual</p><p className="font-heading text-lg font-semibold tabular">{burn.lte(0) ? "Sin déficit" : formatMoney(burn)}</p></div>
          <div className="px-4 py-3"><p className="text-xs text-muted-foreground">Liquidez disponible</p><p className="font-heading text-lg font-semibold tabular">{formatMoney(liquid)}</p></div>
          <div className="px-4 py-3"><p className="text-xs text-muted-foreground">Te sostiene</p><p className="font-heading text-lg font-semibold">{runway === null ? "Indefinidamente" : `${runway.toFixed(1)} meses`}</p><p className="text-xs text-muted-foreground">{runway ? `hasta ≈ ${formatDate(addMonths(start, Math.floor(runway.toNumber())))}` : ""}</p></div>
        </div>
        <Verdict tone={runway === null || runway.gte(6) ? "ok" : runway.gte(3) ? "warn" : "bad"}>
          {runway === null ? "Tus ingresos restantes cubren tus gastos." : runway.gte(6) ? "Tienes un colchón sólido (6+ meses)." : runway.gte(3) ? "Colchón aceptable; prioriza fortalecer tu fondo de emergencia." : "Colchón insuficiente: menos de 3 meses. Prioriza tu fondo de emergencia."}
        </Verdict>
      </TabsContent>
    </Tabs>
  );
}
