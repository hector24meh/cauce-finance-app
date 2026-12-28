import { addDays, clampedDate } from "@/lib/dates";
import { Decimal, type MoneyInput, percentOf, roundMoney, toDecimal, ZERO } from "@/lib/money";

/**
 * Reglas de tarjetas de crédito en México.
 * - Saldo de la cuenta en el libro mayor: negativo = adeudo.
 * - Pago mínimo (regla Banxico, Circular 13/2011): el mayor entre
 *     a) 1.5 % del saldo revolvente + intereses + IVA de intereses, y
 *     b) 1.25 % del límite de crédito,
 *   acotado al saldo exigible. Se suman las mensualidades MSI del periodo.
 * - Pago para no generar intereses = saldo exigible al corte − MSI no facturados.
 */

export const IVA_RATE = new Decimal("0.16");

export interface CycleDates {
  periodStart: Date;
  periodEnd: Date; // fecha de corte
  dueDate: Date; // fecha límite de pago
}

/** Ciclo de facturación que contiene `date`. */
export function cycleFor(date: Date, statementDay: number, paymentDueDays: number): CycleDates {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1;
  const cutThisMonth = clampedDate(y, m, statementDay);
  const periodEnd = date.getTime() <= cutThisMonth.getTime() ? cutThisMonth : clampedDate(y, m + 1, statementDay);
  const prevCut = clampedDate(periodEnd.getUTCFullYear(), periodEnd.getUTCMonth(), statementDay);
  return { periodStart: addDays(prevCut, 1), periodEnd, dueDate: addDays(periodEnd, paymentDueDays) };
}

/** Último ciclo cerrado (corte ya ocurrido) respecto a `today`. */
export function lastClosedCycle(today: Date, statementDay: number, paymentDueDays: number): CycleDates {
  const current = cycleFor(today, statementDay, paymentDueDays);
  if (current.periodEnd.getTime() === today.getTime()) return current;
  return cycleFor(addDays(current.periodStart, -1), statementDay, paymentDueDays);
}

/** Primera fecha de mensualidad MSI: la fecha límite del ciclo en que se hizo la compra. */
export function firstInstallmentDueDate(purchaseDate: Date, statementDay: number, paymentDueDays: number): Date {
  return cycleFor(purchaseDate, statementDay, paymentDueDays).dueDate;
}

/** Adeudo positivo a partir del saldo del libro mayor (negativo = deuda). */
export function debtFromLedgerBalance(balance: MoneyInput): Decimal {
  const b = toDecimal(balance);
  return b.isNegative() ? b.negated() : ZERO;
}

export function availableCredit(limit: MoneyInput, ledgerBalance: MoneyInput): Decimal {
  // Un saldo a favor (positivo) aumenta el disponible.
  return roundMoney(toDecimal(limit).plus(toDecimal(ledgerBalance)));
}

export function creditUtilization(limit: MoneyInput, ledgerBalance: MoneyInput): Decimal | null {
  return percentOf(debtFromLedgerBalance(ledgerBalance), limit);
}

export interface PaymentRequirementInput {
  /** Adeudo total al corte (positivo), incluye MSI aún no facturados. */
  totalDebtAtCut: MoneyInput;
  /** Mensualidades MSI que aún no vencen tras este corte. */
  unbilledInstallments: MoneyInput;
  /** Mensualidades MSI que vencen en este periodo. */
  installmentsDue: MoneyInput;
  creditLimit: MoneyInput;
  /** Intereses del periodo (si el periodo anterior no se pagó completo). */
  periodInterest?: MoneyInput;
}

export interface PaymentRequirement {
  noInterestPayment: Decimal;
  minimumPayment: Decimal;
  revolvingBalance: Decimal;
}

export function paymentRequirement(input: PaymentRequirementInput): PaymentRequirement {
  const total = roundMoney(input.totalDebtAtCut);
  const unbilled = roundMoney(input.unbilledInstallments);
  const due = roundMoney(input.installmentsDue);
  const interest = roundMoney(input.periodInterest ?? 0);
  const noInterestPayment = Decimal.max(total.minus(unbilled), ZERO);
  const revolvingBalance = Decimal.max(noInterestPayment.minus(due), ZERO);
  if (noInterestPayment.isZero()) return { noInterestPayment, minimumPayment: ZERO, revolvingBalance };
  const ruleA = revolvingBalance.times("0.015").plus(interest).plus(interest.times(IVA_RATE));
  const ruleB = toDecimal(input.creditLimit).times("0.0125");
  const minimumRevolving = Decimal.min(Decimal.max(ruleA, ruleB), revolvingBalance.plus(interest.times(IVA_RATE.plus(1))));
  const minimumPayment = roundMoney(Decimal.min(minimumRevolving.plus(due), noInterestPayment));
  return { noInterestPayment, minimumPayment, revolvingBalance };
}

/**
 * Estimación del interés mensual si se paga menos del "pago para no generar intereses".
 * Aproximación sobre saldo insoluto (los bancos usan saldo promedio diario); incluye IVA.
 */
export function estimateMonthlyInterest(unpaidBalance: MoneyInput, annualRatePct: MoneyInput): Decimal {
  const monthly = toDecimal(annualRatePct).dividedBy(1200);
  const interest = Decimal.max(toDecimal(unpaidBalance), 0).times(monthly);
  return roundMoney(interest.times(IVA_RATE.plus(1)));
}
