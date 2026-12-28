import { addDays, addMonths } from "@/lib/dates";
import { Decimal, type MoneyInput, roundMoney, toDecimal, ZERO } from "@/lib/money";

/**
 * Amortización francesa (pago fijo). Distingue capital e interés en cada periodo,
 * redondea a centavos por periodo y ajusta el último pago para cerrar en cero exacto.
 */

export type Frequency = "WEEKLY" | "BIWEEKLY" | "MONTHLY";

export const PERIODS_PER_YEAR: Record<Frequency, number> = { WEEKLY: 52, BIWEEKLY: 26, MONTHLY: 12 };

/** Tasa por periodo a partir de una tasa anual nominal en porcentaje. */
export function periodicRate(annualRatePct: MoneyInput, frequency: Frequency): Decimal {
  return toDecimal(annualRatePct).dividedBy(100).dividedBy(PERIODS_PER_YEAR[frequency]);
}

/** Pago fijo: P·r / (1 − (1+r)^−n). Con tasa 0, P/n. */
export function fixedPayment(principal: MoneyInput, rate: Decimal, periods: number): Decimal {
  if (periods <= 0) throw new RangeError("El plazo debe ser mayor a cero");
  const p = toDecimal(principal);
  if (p.lte(0)) return ZERO;
  if (rate.isZero()) return roundMoney(p.dividedBy(periods));
  const factor = rate.plus(1).pow(-periods);
  return roundMoney(p.times(rate).dividedBy(new Decimal(1).minus(factor)));
}

export function nextPaymentDate(date: Date, frequency: Frequency, anchorDay: number): Date {
  if (frequency === "MONTHLY") return addMonths(date, 1, anchorDay);
  return addDays(date, frequency === "WEEKLY" ? 7 : 14);
}

export function paymentDateAt(first: Date, frequency: Frequency, index: number): Date {
  if (frequency === "MONTHLY") return addMonths(first, index, first.getUTCDate());
  return addDays(first, index * (frequency === "WEEKLY" ? 7 : 14));
}

export interface AmortizationRow {
  period: number;
  date: Date;
  payment: Decimal;
  interest: Decimal;
  principal: Decimal;
  extra: Decimal;
  balance: Decimal;
}

export interface ScheduleInput {
  principal: MoneyInput;
  annualRatePct: MoneyInput;
  frequency: Frequency;
  /** Plazo original, usado si no se da `payment`. */
  periods: number;
  /** Pago pactado; si se omite se calcula. */
  payment?: MoneyInput;
  firstPaymentDate: Date;
  /** Aportaciones extraordinarias a capital por número de periodo (1-based). */
  extraPayments?: Record<number, MoneyInput>;
  /** Aportación extraordinaria fija en cada periodo. */
  recurringExtra?: MoneyInput;
  /**
   * "term": tras un abono extra se mantiene el pago y se reduce el plazo.
   * "payment": se mantiene el plazo y se recalcula un pago menor.
   */
  strategy?: "term" | "payment";
  /** Tope de seguridad para evitar ciclos infinitos con pagos insuficientes. */
  maxPeriods?: number;
}

export interface ScheduleResult {
  rows: AmortizationRow[];
  totalInterest: Decimal;
  totalPaid: Decimal;
  payoffDate: Date | null;
  periods: number;
  /** true si el pago no cubre siquiera los intereses (amortización negativa). */
  negativeAmortization: boolean;
}

export function amortizationSchedule(input: ScheduleInput): ScheduleResult {
  const rate = periodicRate(input.annualRatePct, input.frequency);
  let balance = roundMoney(input.principal);
  let payment = input.payment !== undefined ? roundMoney(input.payment) : fixedPayment(balance, rate, input.periods);
  const strategy = input.strategy ?? "term";
  const recurringExtra = roundMoney(input.recurringExtra ?? 0);
  const maxPeriods = input.maxPeriods ?? 1200;
  const rows: AmortizationRow[] = [];
  let totalInterest = ZERO;
  let totalPaid = ZERO;
  let negativeAmortization = false;

  for (let period = 1; balance.greaterThan(0) && period <= maxPeriods; period++) {
    const interest = roundMoney(balance.times(rate));
    if (payment.lte(interest) && recurringExtra.isZero() && !input.extraPayments?.[period]) {
      negativeAmortization = true;
      break;
    }
    let principal = payment.minus(interest);
    let thisPayment = payment;
    // El último periodo pactado absorbe el residuo de redondeo (centavos), como en un crédito real.
    const isLastContracted = period === input.periods;
    if (principal.gte(balance) || (isLastContracted && balance.minus(principal).abs().lt(payment))) {
      principal = balance;
      thisPayment = balance.plus(interest);
    }
    const remainingAfterRegular = balance.minus(principal);
    const requestedExtra = roundMoney(toDecimal(input.extraPayments?.[period] ?? 0).plus(recurringExtra));
    const extra = Decimal.min(requestedExtra, remainingAfterRegular);
    balance = remainingAfterRegular.minus(extra);
    totalInterest = totalInterest.plus(interest);
    totalPaid = totalPaid.plus(thisPayment).plus(extra);
    rows.push({
      period,
      date: paymentDateAt(input.firstPaymentDate, input.frequency, period - 1),
      payment: thisPayment,
      interest,
      principal,
      extra,
      balance,
    });
    if (extra.greaterThan(0) && strategy === "payment" && balance.greaterThan(0)) {
      const remainingPeriods = input.periods - period;
      if (remainingPeriods > 0) payment = fixedPayment(balance, rate, remainingPeriods);
    }
  }

  return {
    rows,
    totalInterest,
    totalPaid,
    payoffDate: balance.isZero() && rows.length ? rows[rows.length - 1].date : null,
    periods: rows.length,
    negativeAmortization,
  };
}

/** Separa un pago real en interés (sobre saldo vigente) y capital. */
export function splitPayment(
  outstanding: MoneyInput,
  annualRatePct: MoneyInput,
  frequency: Frequency,
  paymentAmount: MoneyInput,
): { interest: Decimal; principal: Decimal } {
  const balance = roundMoney(outstanding);
  const payment = roundMoney(paymentAmount);
  const interest = Decimal.min(roundMoney(balance.times(periodicRate(annualRatePct, frequency))), payment);
  const principal = Decimal.min(payment.minus(interest), balance);
  return { interest, principal };
}

// ───────────── Estrategias de liquidación múltiple: bola de nieve vs. avalancha ─────────────

export interface DebtForStrategy {
  id: string;
  name: string;
  balance: MoneyInput;
  annualRatePct: MoneyInput;
  minimumPayment: MoneyInput;
}

export interface StrategyResult {
  strategy: "snowball" | "avalanche";
  months: number;
  totalInterest: Decimal;
  totalPaid: Decimal;
  payoffOrder: { id: string; name: string; month: number }[];
  /** Saldo total al final de cada mes, para graficar. */
  timeline: Decimal[];
  feasible: boolean;
}

/**
 * Simula mes a mes. Cada deuda recibe su pago mínimo; el excedente del presupuesto se
 * dirige a la deuda objetivo (menor saldo = bola de nieve; mayor tasa = avalancha).
 * Al liquidarse una deuda, su pago mínimo se suma al excedente ("efecto cascada").
 */
export function simulatePayoffStrategy(
  debts: DebtForStrategy[],
  monthlyBudget: MoneyInput,
  strategy: "snowball" | "avalanche",
  maxMonths = 600,
): StrategyResult {
  const state = debts.map((d) => ({
    id: d.id,
    name: d.name,
    balance: roundMoney(d.balance),
    rate: toDecimal(d.annualRatePct).dividedBy(1200),
    minimum: roundMoney(d.minimumPayment),
  }));
  const budget = roundMoney(monthlyBudget);
  const totalMinimum = state.reduce((acc, d) => acc.plus(d.minimum), ZERO);
  const payoffOrder: StrategyResult["payoffOrder"] = [];
  const timeline: Decimal[] = [];
  let totalInterest = ZERO;
  let totalPaid = ZERO;

  if (budget.lt(totalMinimum)) {
    return { strategy, months: 0, totalInterest, totalPaid, payoffOrder, timeline, feasible: false };
  }

  let month = 0;
  while (state.some((d) => d.balance.greaterThan(0)) && month < maxMonths) {
    month++;
    for (const d of state) {
      if (d.balance.lte(0)) continue;
      const interest = roundMoney(d.balance.times(d.rate));
      d.balance = d.balance.plus(interest);
      totalInterest = totalInterest.plus(interest);
    }
    let available = budget;
    for (const d of state) {
      if (d.balance.lte(0)) continue;
      const pay = Decimal.min(d.minimum, d.balance);
      d.balance = d.balance.minus(pay);
      available = available.minus(pay);
      totalPaid = totalPaid.plus(pay);
    }
    const ordered = state
      .filter((d) => d.balance.greaterThan(0))
      .sort((a, b) =>
        strategy === "snowball"
          ? a.balance.comparedTo(b.balance) || b.rate.comparedTo(a.rate)
          : b.rate.comparedTo(a.rate) || a.balance.comparedTo(b.balance),
      );
    for (const d of ordered) {
      if (available.lte(0)) break;
      const pay = Decimal.min(available, d.balance);
      d.balance = d.balance.minus(pay);
      available = available.minus(pay);
      totalPaid = totalPaid.plus(pay);
    }
    for (const d of state) {
      if (d.balance.lte(0) && !payoffOrder.some((p) => p.id === d.id)) {
        payoffOrder.push({ id: d.id, name: d.name, month });
      }
    }
    timeline.push(state.reduce((acc, d) => acc.plus(Decimal.max(d.balance, 0)), ZERO));
  }

  const feasible = state.every((d) => d.balance.lte(0));
  return { strategy, months: month, totalInterest, totalPaid, payoffOrder, timeline, feasible };
}
