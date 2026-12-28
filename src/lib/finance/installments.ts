import { addMonths } from "@/lib/dates";
import { Decimal, type MoneyInput, splitEvenly, ZERO } from "@/lib/money";

/**
 * Meses sin intereses (MSI). El gasto se reconoce completo en la fecha de compra
 * (base devengado); este módulo modela sólo la OBLIGACIÓN de pago mensual.
 */

export interface InstallmentPlanInput {
  total: MoneyInput;
  months: number;
  firstDueDate: Date;
}

export interface InstallmentPayment {
  number: number;
  dueDate: Date;
  amount: Decimal;
}

export function installmentSchedule(plan: InstallmentPlanInput): InstallmentPayment[] {
  const parts = splitEvenly(plan.total, plan.months);
  const anchor = plan.firstDueDate.getUTCDate();
  return parts.map((amount, i) => ({ number: i + 1, dueDate: addMonths(plan.firstDueDate, i, anchor), amount }));
}

export interface InstallmentStatusAt {
  paidCount: number;
  remainingCount: number;
  /** Suma de mensualidades con vencimiento ≤ fecha. */
  billed: Decimal;
  /** Suma de mensualidades aún no facturadas (vencen después de la fecha). */
  unbilled: Decimal;
  nextPayment: InstallmentPayment | null;
}

export function installmentStatusAt(plan: InstallmentPlanInput, asOf: Date): InstallmentStatusAt {
  const schedule = installmentSchedule(plan);
  let billed = ZERO;
  let unbilled = ZERO;
  let paidCount = 0;
  let nextPayment: InstallmentPayment | null = null;
  for (const p of schedule) {
    if (p.dueDate.getTime() <= asOf.getTime()) {
      billed = billed.plus(p.amount);
      paidCount++;
    } else {
      unbilled = unbilled.plus(p.amount);
      nextPayment ??= p;
    }
  }
  return { paidCount, remainingCount: schedule.length - paidCount, billed, unbilled, nextPayment };
}

/** Mensualidades MSI que vencen dentro del rango [from, to]. */
export function installmentsDueBetween(plan: InstallmentPlanInput, from: Date, to: Date): InstallmentPayment[] {
  return installmentSchedule(plan).filter(
    (p) => p.dueDate.getTime() >= from.getTime() && p.dueDate.getTime() <= to.getTime(),
  );
}
