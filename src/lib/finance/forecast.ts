import { addDays, diffDays, monthKey, toISODate } from "@/lib/dates";
import { occurrencesBetween, type RecurrenceFrequency } from "@/lib/finance/recurrence";
import { Decimal, type MoneyInput, toDecimal, ZERO } from "@/lib/money";

/**
 * Proyección de liquidez (flujo de efectivo) día a día.
 *
 * Modelo (explicable):
 *  saldo(t) = saldo líquido inicial
 *           + ingresos recurrentes × (1 + Δingreso)
 *           − gastos recurrentes × (1 + Δgasto) × inflación acumulada
 *           + ingreso variable promedio × (1 + Δingreso)           (repartido por día)
 *           − gasto variable promedio × (1 + Δgasto) × inflación   (repartido por día)
 *           − obligaciones contractuales (tarjetas, MSI, préstamos) en su fecha, sin escalar
 *           ± eventos únicos definidos por el usuario.
 * Las transferencias entre cuentas líquidas no alteran la liquidez y se excluyen.
 */

export interface RecurringRule {
  label: string;
  amount: MoneyInput;
  kind: "income" | "expense";
  frequency: RecurrenceFrequency;
  startDate: Date;
  endDate?: Date | null;
  monthDays?: number[];
}

export interface FixedEvent {
  date: Date;
  /** Con signo: positivo entra, negativo sale. */
  amount: MoneyInput;
  label: string;
  kind: "card" | "installment" | "loan" | "pending" | "one_time";
}

export interface Assumptions {
  /** Cambio porcentual del ingreso (p. ej. −10). */
  incomeChangePct: number;
  /** Cambio porcentual del gasto (recurrente y variable). */
  expenseChangePct: number;
  /** Inflación anual aplicada a gastos (compuesta mensual). */
  inflationPct: number;
  /** Ingreso/gasto adicional mensual (p. ej. nueva mensualidad). */
  extraMonthlyIncome: number;
  extraMonthlyExpense: number;
}

export const SCENARIO_PRESETS: Record<"optimistic" | "base" | "pessimistic", Assumptions & { label: string }> = {
  optimistic: { label: "Optimista", incomeChangePct: 5, expenseChangePct: -10, inflationPct: 3.5, extraMonthlyIncome: 0, extraMonthlyExpense: 0 },
  base: { label: "Base", incomeChangePct: 0, expenseChangePct: 0, inflationPct: 4.5, extraMonthlyIncome: 0, extraMonthlyExpense: 0 },
  pessimistic: { label: "Pesimista", incomeChangePct: -10, expenseChangePct: 10, inflationPct: 6, extraMonthlyIncome: 0, extraMonthlyExpense: 0 },
};

export interface ForecastInput {
  start: Date;
  horizonDays: number;
  startingBalance: MoneyInput;
  recurring: RecurringRule[];
  variableMonthlyIncome: MoneyInput;
  variableMonthlyExpense: MoneyInput;
  events: FixedEvent[];
  assumptions: Assumptions;
}

export interface ForecastPoint {
  date: string;
  balance: Decimal;
  inflow: Decimal;
  outflow: Decimal;
}

export interface ForecastMonth {
  month: string;
  opening: Decimal;
  inflow: Decimal;
  outflow: Decimal;
  closing: Decimal;
}

export interface ForecastResult {
  points: ForecastPoint[];
  months: ForecastMonth[];
  endingBalance: Decimal;
  minBalance: Decimal;
  minDate: string;
  firstNegativeDate: string | null;
  totalInflow: Decimal;
  totalOutflow: Decimal;
}

export function forecastCashflow(input: ForecastInput): ForecastResult {
  const a = input.assumptions;
  const incomeFactor = new Decimal(1).plus(new Decimal(a.incomeChangePct).dividedBy(100));
  const expenseFactor = new Decimal(1).plus(new Decimal(a.expenseChangePct).dividedBy(100));
  const monthlyInflation = new Decimal(1).plus(new Decimal(a.inflationPct).dividedBy(100)).pow(new Decimal(1).dividedBy(12));
  const end = addDays(input.start, input.horizonDays);

  // Flujos discretos por día.
  const byDay = new Map<string, { inflow: Decimal; outflow: Decimal }>();
  const add = (date: Date, amount: Decimal) => {
    const key = toISODate(date);
    const e = byDay.get(key) ?? { inflow: ZERO, outflow: ZERO };
    if (amount.greaterThanOrEqualTo(0)) e.inflow = e.inflow.plus(amount);
    else e.outflow = e.outflow.plus(amount.negated());
    byDay.set(key, e);
  };
  const inflationAt = (date: Date) => monthlyInflation.pow(Math.max(diffDays(input.start, date), 0) / 30.4375);

  for (const rule of input.recurring) {
    for (const date of occurrencesBetween(rule, addDays(input.start, 1), end, 5000)) {
      const amount = toDecimal(rule.amount);
      add(date, rule.kind === "income" ? amount.times(incomeFactor) : amount.times(expenseFactor).times(inflationAt(date)).negated());
    }
  }
  for (const e of input.events) {
    if (e.date > end) continue;
    add(e.date < input.start ? addDays(input.start, 1) : e.date, toDecimal(e.amount));
  }

  const dailyVariableIncome = toDecimal(input.variableMonthlyIncome).plus(a.extraMonthlyIncome).times(incomeFactor).times(12).dividedBy(365);
  const dailyVariableExpenseBase = toDecimal(input.variableMonthlyExpense).times(expenseFactor).plus(a.extraMonthlyExpense).times(12).dividedBy(365);

  let balance = toDecimal(input.startingBalance);
  let minBalance = balance;
  let minDate = toISODate(input.start);
  let firstNegativeDate: string | null = balance.isNegative() ? toISODate(input.start) : null;
  let totalInflow = ZERO;
  let totalOutflow = ZERO;
  const points: ForecastPoint[] = [{ date: toISODate(input.start), balance, inflow: ZERO, outflow: ZERO }];
  const months = new Map<string, ForecastMonth>();

  for (let i = 1; i <= input.horizonDays; i++) {
    const date = addDays(input.start, i);
    const key = toISODate(date);
    const discrete = byDay.get(key) ?? { inflow: ZERO, outflow: ZERO };
    const inflow = discrete.inflow.plus(dailyVariableIncome);
    const outflow = discrete.outflow.plus(dailyVariableExpenseBase.times(inflationAt(date)));
    const opening = balance;
    balance = balance.plus(inflow).minus(outflow);
    totalInflow = totalInflow.plus(inflow);
    totalOutflow = totalOutflow.plus(outflow);
    if (balance.lessThan(minBalance)) {
      minBalance = balance;
      minDate = key;
    }
    if (!firstNegativeDate && balance.isNegative()) firstNegativeDate = key;
    points.push({ date: key, balance, inflow, outflow });
    const mk = monthKey(date);
    const m = months.get(mk) ?? { month: mk, opening, inflow: ZERO, outflow: ZERO, closing: opening };
    m.inflow = m.inflow.plus(inflow);
    m.outflow = m.outflow.plus(outflow);
    m.closing = balance;
    months.set(mk, m);
  }

  const round = (d: Decimal) => d.toDecimalPlaces(2);
  return {
    points: points.map((p) => ({ ...p, balance: round(p.balance), inflow: round(p.inflow), outflow: round(p.outflow) })),
    months: [...months.values()].map((m) => ({ month: m.month, opening: round(m.opening), inflow: round(m.inflow), outflow: round(m.outflow), closing: round(m.closing) })),
    endingBalance: round(balance),
    minBalance: round(minBalance),
    minDate,
    firstNegativeDate,
    totalInflow: round(totalInflow),
    totalOutflow: round(totalOutflow),
  };
}

/** Ahorro acumulado proyectado (para el simulador): flujo neto mensual con crecimiento compuesto opcional. */
export function projectSavings(monthlyNet: MoneyInput, months: number, annualReturnPct = 0, initial: MoneyInput = 0): Decimal[] {
  const r = new Decimal(annualReturnPct).dividedBy(1200);
  const out: Decimal[] = [];
  let balance = toDecimal(initial);
  for (let i = 0; i < months; i++) {
    balance = balance.times(r.plus(1)).plus(toDecimal(monthlyNet));
    out.push(balance.toDecimalPlaces(2));
  }
  return out;
}

/** Meses para acumular un objetivo con aportación mensual y rendimiento; null si nunca se alcanza. */
export function monthsToTarget(target: MoneyInput, monthly: MoneyInput, annualReturnPct = 0, initial: MoneyInput = 0, max = 1200): number | null {
  const t = toDecimal(target);
  const r = new Decimal(annualReturnPct).dividedBy(1200);
  let balance = toDecimal(initial);
  if (balance.gte(t)) return 0;
  for (let i = 1; i <= max; i++) {
    balance = balance.times(r.plus(1)).plus(toDecimal(monthly));
    if (balance.gte(t)) return i;
  }
  return null;
}
