import "server-only";
import { Prisma } from "@prisma/client";
import { INTEREST_CATEGORY_NAME } from "@/config/default-categories";
import { db } from "@/lib/db";
import { parseISODate } from "@/lib/dates";
import { amortizationSchedule, fixedPayment, paymentDateAt, periodicRate, splitPayment, type Frequency } from "@/lib/finance/amortization";
import { fingerprint } from "@/lib/finance/duplicates";
import { Decimal, sumBy, toDecimal, ZERO } from "@/lib/money";
import { toISODate } from "@/lib/dates";
import { audit } from "@/services/audit-service";
import type { DebtInput, DebtPaymentInput } from "@/schemas/debt";
import { DomainError } from "@/types/action";

export async function listDebts(userId: string, today: Date) {
  const debts = await db.debt.findMany({
    where: { userId },
    include: { payments: { orderBy: { date: "asc" } }, paymentAccount: { select: { id: true, name: true } } },
    orderBy: [{ status: "asc" }, { createdAt: "asc" }],
  });
  return debts.map((d) => {
    const principalPaid = sumBy(d.payments, (p) => p.principal);
    const interestPaid = sumBy(d.payments, (p) => p.interest);
    const outstanding = Decimal.max(toDecimal(d.originalAmount).minus(principalPaid), ZERO);
    const regularPayments = d.payments.filter((p) => !p.isExtra).length;
    const frequency = d.frequency as Frequency;
    const nextPaymentDate = outstanding.greaterThan(0) ? paymentDateAt(d.firstPaymentDate, frequency, regularPayments) : null;
    // Calendario restante desde hoy con el pago pactado (refleja abonos extraordinarios ya hechos).
    const remaining = outstanding.greaterThan(0) && nextPaymentDate
      ? amortizationSchedule({ principal: outstanding, annualRatePct: d.annualInterestRate, frequency, periods: Math.max(d.termPeriods - regularPayments, 1), payment: d.paymentAmount, firstPaymentDate: nextPaymentDate })
      : null;
    const contract = amortizationSchedule({ principal: d.originalAmount, annualRatePct: d.annualInterestRate, frequency, periods: d.termPeriods, payment: d.paymentAmount, firstPaymentDate: d.firstPaymentDate });
    return {
      ...d,
      principalPaid,
      interestPaid,
      outstanding,
      paidPct: toDecimal(d.originalAmount).isZero() ? ZERO : principalPaid.dividedBy(toDecimal(d.originalAmount)).times(100),
      nextPaymentDate,
      overdue: !!nextPaymentDate && nextPaymentDate < today,
      remaining,
      contract,
      maturityDate: contract.rows.at(-1)?.date ?? null,
      projectedPayoff: remaining?.payoffDate ?? null,
      projectedInterest: remaining?.totalInterest ?? ZERO,
    };
  });
}

export type DebtSummary = Awaited<ReturnType<typeof listDebts>>[number];

async function assertPaymentAccount(userId: string, accountId: string | null) {
  if (!accountId) return;
  const a = await db.account.findFirst({ where: { id: accountId, userId } });
  if (!a) throw new DomainError("Cuenta no encontrada");
  if (a.type === "CREDIT_CARD") throw new DomainError("Los préstamos no se pagan con tarjeta de crédito en Cauce");
}

function debtData(input: DebtInput) {
  const payment = input.paymentAmount
    ? new Prisma.Decimal(input.paymentAmount)
    : new Prisma.Decimal(fixedPayment(input.originalAmount, periodicRate(input.annualInterestRate, input.frequency), input.termPeriods).toFixed(2));
  return {
    name: input.name,
    kind: input.kind,
    lender: input.lender,
    originalAmount: new Prisma.Decimal(input.originalAmount),
    annualInterestRate: new Prisma.Decimal(input.annualInterestRate),
    termPeriods: input.termPeriods,
    frequency: input.frequency,
    startDate: parseISODate(input.startDate),
    firstPaymentDate: parseISODate(input.firstPaymentDate),
    paymentAmount: payment,
    paymentAccountId: input.paymentAccountId,
    notes: input.notes,
  };
}

export async function createDebt(userId: string, input: DebtInput) {
  await assertPaymentAccount(userId, input.paymentAccountId);
  const d = await db.debt.create({ data: { userId, ...debtData(input) } });
  await audit({ userId, action: "create", entity: "Debt", entityId: d.id });
  return d;
}

export async function updateDebt(userId: string, id: string, input: DebtInput) {
  await assertPaymentAccount(userId, input.paymentAccountId);
  const debt = await db.debt.findFirst({ where: { id, userId }, include: { payments: { select: { principal: true } } } });
  if (!debt) throw new DomainError("Deuda no encontrada");
  if (new Prisma.Decimal(input.originalAmount).lessThan(sumBy(debt.payments, (p) => p.principal).toString())) {
    throw new DomainError("El monto original no puede ser menor al capital ya pagado");
  }
  await db.debt.update({ where: { id }, data: debtData(input) });
  await syncDebtStatus(userId, id);
  await audit({ userId, action: "update", entity: "Debt", entityId: id });
}

export async function deleteDebt(userId: string, id: string) {
  const debt = await db.debt.findFirst({ where: { id, userId } });
  if (!debt) throw new DomainError("Deuda no encontrada");
  // Los pagos y sus transacciones se eliminan en cascada: los saldos de las cuentas se recalculan.
  await db.debt.delete({ where: { id } });
  await audit({ userId, action: "delete", entity: "Debt", entityId: id });
}

async function interestCategoryId(userId: string): Promise<string> {
  const existing = await db.category.findFirst({ where: { userId, name: INTEREST_CATEGORY_NAME, kind: "EXPENSE" } });
  if (existing) return existing.id;
  const created = await db.category.create({ data: { userId, name: INTEREST_CATEGORY_NAME, kind: "EXPENSE", color: "#9B4D4D", icon: "percent", isSystem: true } });
  return created.id;
}

/** Sugerencia de reparto interés/capital para un pago a una fecha (interés sobre saldo vigente). */
export async function suggestSplit(userId: string, debtId: string, amount: string, isExtra: boolean) {
  const [d] = (await listDebts(userId, new Date())).filter((x) => x.id === debtId);
  if (!d) throw new DomainError("Deuda no encontrada");
  if (isExtra) return { interest: ZERO, principal: Decimal.min(toDecimal(amount), d.outstanding) };
  return splitPayment(d.outstanding, d.annualInterestRate, d.frequency as Frequency, amount);
}

/**
 * Registra un abono: el capital reduce el pasivo (transacción DEBT_PAYMENT, no es gasto) y el
 * interés es un gasto (transacción EXPENSE en "Intereses y comisiones"). Ambas quedan ligadas al pago.
 */
export async function registerDebtPayment(userId: string, input: DebtPaymentInput) {
  const debt = await db.debt.findFirst({ where: { id: input.debtId, userId }, include: { payments: { select: { principal: true } } } });
  if (!debt) throw new DomainError("Deuda no encontrada");
  const account = await db.account.findFirst({ where: { id: input.fromAccountId, userId, status: "ACTIVE" } });
  if (!account) throw new DomainError("Cuenta de pago no encontrada");
  if (account.type === "CREDIT_CARD") throw new DomainError("Elige una cuenta de débito o efectivo");

  const outstanding = toDecimal(debt.originalAmount).minus(sumBy(debt.payments, (p) => p.principal));
  if (outstanding.lte(0)) throw new DomainError("La deuda ya está liquidada");
  let principal: Decimal;
  let interest: Decimal;
  if (input.principal !== null && input.interest !== null) {
    principal = toDecimal(input.principal);
    interest = toDecimal(input.interest);
  } else if (input.isExtra) {
    principal = toDecimal(input.amount);
    interest = ZERO;
  } else {
    ({ principal, interest } = splitPayment(outstanding, debt.annualInterestRate, debt.frequency as Frequency, input.amount));
  }
  if (principal.greaterThan(outstanding)) throw new DomainError(`El abono a capital excede el saldo pendiente (${outstanding.toFixed(2)})`);
  if (principal.plus(interest).lte(0)) throw new DomainError("El pago debe ser mayor a cero");

  const date = parseISODate(input.date);
  const categoryId = interest.greaterThan(0) ? await interestCategoryId(userId) : null;
  const payment = await db.$transaction(async (tx) => {
    const p = await tx.debtPayment.create({
      data: { userId, debtId: debt.id, date, principal: new Prisma.Decimal(principal.toFixed(2)), interest: new Prisma.Decimal(interest.toFixed(2)), isExtra: input.isExtra, fromAccountId: account.id, notes: input.notes },
    });
    const base = { userId, date, accountId: account.id, status: "CLEARED" as const, paymentMethod: "TRANSFER" as const, debtPaymentId: p.id };
    if (principal.greaterThan(0)) {
      const description = `${input.isExtra ? "Abono extraordinario" : "Abono a capital"}: ${debt.name}`;
      await tx.transaction.create({ data: { ...base, type: "DEBT_PAYMENT", amount: new Prisma.Decimal(principal.toFixed(2)), description, fingerprint: fingerprint(input.date, principal, description) } });
    }
    if (interest.greaterThan(0)) {
      const description = `Intereses: ${debt.name}`;
      await tx.transaction.create({ data: { ...base, type: "EXPENSE", categoryId, amount: new Prisma.Decimal(interest.toFixed(2)), description, fingerprint: fingerprint(input.date, interest, description) } });
    }
    return p;
  });
  await syncDebtStatus(userId, debt.id);
  await audit({ userId, action: "create", entity: "DebtPayment", entityId: payment.id, metadata: { debtId: debt.id, isExtra: input.isExtra } });
  return payment;
}

export async function deleteDebtPayment(userId: string, paymentId: string) {
  const p = await db.debtPayment.findFirst({ where: { id: paymentId, userId } });
  if (!p) throw new DomainError("Pago no encontrado");
  await db.debtPayment.delete({ where: { id: p.id } }); // cascada a sus transacciones
  await syncDebtStatus(userId, p.debtId);
  await audit({ userId, action: "delete", entity: "DebtPayment", entityId: p.id });
}

async function syncDebtStatus(userId: string, debtId: string) {
  const d = await db.debt.findFirst({ where: { id: debtId, userId }, include: { payments: { select: { principal: true } } } });
  if (!d) return;
  const outstanding = toDecimal(d.originalAmount).minus(sumBy(d.payments, (p) => p.principal));
  const status = outstanding.lte(0) ? "PAID_OFF" : "ACTIVE";
  if (status !== d.status) await db.debt.update({ where: { id: debtId }, data: { status } });
}

export function debtFormValues(d: DebtSummary): DebtInput {
  return {
    name: d.name,
    kind: d.kind,
    lender: d.lender,
    originalAmount: d.originalAmount.toFixed(2),
    annualInterestRate: d.annualInterestRate.toFixed(4).replace(/\.?0+$/, ""),
    termPeriods: d.termPeriods,
    frequency: d.frequency,
    startDate: toISODate(d.startDate),
    firstPaymentDate: toISODate(d.firstPaymentDate),
    paymentAmount: d.paymentAmount.toFixed(2),
    paymentAccountId: d.paymentAccountId,
    notes: d.notes,
  };
}
