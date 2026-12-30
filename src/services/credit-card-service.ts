import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, addMonths, monthKey, startOfMonth } from "@/lib/dates";
import {
  availableCredit,
  creditUtilization,
  cycleFor,
  debtFromLedgerBalance,
  estimateMonthlyInterest,
  lastClosedCycle,
  paymentRequirement,
} from "@/lib/finance/credit-card";
import { installmentSchedule, installmentStatusAt } from "@/lib/finance/installments";
import { Decimal, sumBy, toDecimal, ZERO } from "@/lib/money";
import { netEffectsByAccount, preOpeningEffects } from "@/repositories/ledger-repository";

const MAX_BACKFILL_STATEMENTS = 24;

type PlanRow = { id: string; months: number; firstDueDate: Date; status: string; transaction: { date: Date; amount: Prisma.Decimal; description: string } };

function plansAsOf(plans: PlanRow[], cut: Date, dueDate: Date) {
  let unbilled = ZERO;
  let due = ZERO;
  for (const p of plans) {
    if (p.status === "CANCELLED" || p.transaction.date > cut) continue;
    for (const inst of installmentSchedule({ total: p.transaction.amount, months: p.months, firstDueDate: p.firstDueDate })) {
      if (inst.dueDate.getTime() > dueDate.getTime()) unbilled = unbilled.plus(inst.amount);
      else if (inst.dueDate.getTime() === dueDate.getTime()) due = due.plus(inst.amount);
    }
  }
  return { unbilled, due };
}

async function periodFlows(userId: string, accountId: string, from: Date, to: Date) {
  const [purchases, refunds, payments] = await Promise.all([
    db.transaction.aggregate({ where: { userId, accountId, status: "CLEARED", type: "EXPENSE", date: { gte: from, lte: to } }, _sum: { amount: true } }),
    db.transaction.aggregate({ where: { userId, accountId, status: "CLEARED", type: "REFUND", date: { gte: from, lte: to } }, _sum: { amount: true } }),
    db.transaction.aggregate({ where: { userId, destinationAccountId: accountId, status: "CLEARED", date: { gte: from, lte: to } }, _sum: { amount: true } }),
  ]);
  return {
    purchases: toDecimal(purchases._sum.amount).minus(toDecimal(refunds._sum.amount)),
    payments: toDecimal(payments._sum.amount),
  };
}

/**
 * Genera (de forma idempotente) los estados de cuenta de ciclos ya cerrados que aún no existen.
 * Cada estado es una fotografía al corte: no se recalcula después.
 */
export async function closeStatements(userId: string, today: Date): Promise<number> {
  const cards = await db.creditCard.findMany({
    where: { userId },
    include: {
      account: { select: { id: true, openedOn: true, initialBalance: true } },
      statements: { orderBy: { periodEnd: "desc" }, take: 1 },
      installments: { include: { transaction: { select: { date: true, amount: true, description: true } } } },
    },
  });
  const preOpening = await preOpeningEffects(userId);
  let created = 0;
  for (const card of cards) {
    // Saldo base efectivo: los movimientos anteriores a la apertura ya están en el saldo inicial.
    const base = toDecimal(card.account.initialBalance).minus(preOpening.get(card.accountId)?.cleared ?? ZERO);
    const last = lastClosedCycle(today, card.statementDay, card.paymentDueDays);
    const cycles = [];
    let cycle = last;
    const floor = card.statements[0]?.periodEnd ?? addDays(card.account.openedOn, -1);
    while (cycle.periodEnd > floor && cycles.length < MAX_BACKFILL_STATEMENTS) {
      if (cycle.periodEnd >= card.account.openedOn) cycles.push(cycle);
      cycle = cycleFor(addDays(cycle.periodStart, -1), card.statementDay, card.paymentDueDays);
    }
    for (const c of cycles.reverse()) {
      const effects = await netEffectsByAccount(userId, c.periodEnd);
      const balance = base.plus(effects.get(card.accountId)?.cleared ?? ZERO);
      const debt = debtFromLedgerBalance(balance);
      const { unbilled, due } = plansAsOf(card.installments, c.periodEnd, c.dueDate);
      const req = paymentRequirement({ totalDebtAtCut: debt, unbilledInstallments: unbilled, installmentsDue: due, creditLimit: card.creditLimit });
      const flows = await periodFlows(userId, card.accountId, c.periodStart, c.periodEnd);
      const res = await db.creditCardStatement.createMany({
        data: [{
          userId,
          creditCardId: card.id,
          periodStart: c.periodStart,
          periodEnd: c.periodEnd,
          dueDate: c.dueDate,
          closingBalance: new Prisma.Decimal(debt.toFixed(2)),
          purchases: new Prisma.Decimal(flows.purchases.toFixed(2)),
          payments: new Prisma.Decimal(flows.payments.toFixed(2)),
          noInterestPayment: new Prisma.Decimal(req.noInterestPayment.toFixed(2)),
          minimumPayment: new Prisma.Decimal(req.minimumPayment.toFixed(2)),
        }],
        skipDuplicates: true,
      });
      created += res.count;
    }
  }
  return created;
}

/**
 * Los cortes que calcula Cauce son fotografías: si después llegan movimientos con fecha anterior
 * (una importación o un estado de cuenta), los cortes desde esa fecha quedan desactualizados. Se
 * borran los calculados (nunca los del banco) y se vuelven a generar con el libro mayor actual.
 */
export async function refreshComputedStatements(userId: string, accountIds: string[], from: Date): Promise<void> {
  const cards = await db.creditCard.findMany({ where: { userId, accountId: { in: accountIds } }, select: { id: true } });
  if (!cards.length) return;
  await db.creditCardStatement.deleteMany({ where: { userId, creditCardId: { in: cards.map((c) => c.id) }, importBatchId: null, periodEnd: { gte: from } } });
  await closeStatements(userId, new Date());
}

/**
 * "historical": corte cuya fecha límite es anterior al alta de la tarjeta en Cauce (p. ej. un estado
 * de cuenta viejo que se importó). Su pago ya está reflejado en el saldo con que se dio de alta, así
 * que no se trata como pendiente ni vencido.
 */
export type StatementStatus = "paid" | "minimum" | "pending" | "overdue" | "no_balance" | "historical";

export function statementStatus(s: { noInterestPayment: Decimal; minimumPayment: Decimal; dueDate: Date }, paidSinceCut: Decimal, today: Date): StatementStatus {
  if (s.noInterestPayment.lte(0)) return "no_balance";
  if (paidSinceCut.gte(s.noInterestPayment)) return "paid";
  if (today > s.dueDate) return paidSinceCut.gte(s.minimumPayment) ? "minimum" : "overdue";
  return paidSinceCut.gte(s.minimumPayment) ? "minimum" : "pending";
}

export async function listCreditCards(userId: string, today: Date) {
  await closeStatements(userId, today);
  const [cards, effects, preOpening] = await Promise.all([
    db.creditCard.findMany({
      where: { userId },
      include: {
        account: true,
        statements: { orderBy: { periodEnd: "desc" }, take: 12 },
        installments: { include: { transaction: { select: { date: true, amount: true, description: true } } }, orderBy: { createdAt: "desc" } },
      },
      orderBy: { account: { name: "asc" } },
    }),
    netEffectsByAccount(userId),
    preOpeningEffects(userId),
  ]);
  return Promise.all(
    cards.map(async (card) => {
      const balance = toDecimal(card.account.initialBalance).minus(preOpening.get(card.accountId)?.cleared ?? ZERO).plus(effects.get(card.accountId)?.cleared ?? ZERO);
      const debt = debtFromLedgerBalance(balance);
      const current = cycleFor(today, card.statementDay, card.paymentDueDays);
      const latest = card.statements[0] ?? null;
      // El último corte vigente: los históricos no generan pagos pendientes, avisos ni intereses estimados.
      const currentLatest = latest && latest.dueDate >= card.account.openedOn ? latest : null;
      const statements = await Promise.all(
        card.statements.map(async (s) => {
          const paid = await db.transaction.aggregate({
            where: { userId, destinationAccountId: card.accountId, status: "CLEARED", date: { gt: s.periodEnd, lte: s.dueDate } },
            _sum: { amount: true },
          });
          const paidSinceCut = toDecimal(paid._sum.amount);
          const typed = { noInterestPayment: toDecimal(s.noInterestPayment), minimumPayment: toDecimal(s.minimumPayment), dueDate: s.dueDate };
          if (s.dueDate < card.account.openedOn) return { ...s, paidSinceCut, status: "historical" as StatementStatus, remainingNoInterest: ZERO };
          return { ...s, paidSinceCut, status: statementStatus(typed, paidSinceCut, today), remainingNoInterest: Decimal.max(typed.noInterestPayment.minus(paidSinceCut), ZERO) };
        }),
      );
      const plans = card.installments
        .filter((p) => p.status !== "CANCELLED")
        .map((p) => {
          const plan = { total: p.transaction.amount, months: p.months, firstDueDate: p.firstDueDate };
          return { ...p, progress: installmentStatusAt(plan, today), schedule: installmentSchedule(plan) };
        });
      const activePlans = plans.filter((p) => p.progress.remainingCount > 0);
      // Por facturar = mensualidades que aún no aparecen en ningún estado de cuenta cerrado.
      const billedThrough = latest?.dueDate ?? today;
      const unbilledMSI = sumBy(activePlans.flatMap((p) => p.schedule.filter((i) => i.dueDate > billedThrough)), (i) => i.amount);
      const revolving = Decimal.max(debt.minus(unbilledMSI), ZERO);
      return {
        id: card.id,
        accountId: card.accountId,
        name: card.account.name,
        institution: card.account.institution,
        color: card.account.color,
        lastFour: card.lastFour,
        status: card.account.status,
        creditLimit: toDecimal(card.creditLimit),
        balance,
        debt,
        available: availableCredit(card.creditLimit, balance),
        utilization: creditUtilization(card.creditLimit, balance),
        annualInterestRate: toDecimal(card.annualInterestRate),
        statementDay: card.statementDay,
        paymentDueDays: card.paymentDueDays,
        currentCycle: current,
        latestStatement: currentLatest ? statements[0] : null,
        /** Último estado de cuenta importado anterior al alta en Cauce (sólo informativo). */
        lastHistorical: statements.find((s) => s.status === "historical") ?? null,
        statements,
        plans: activePlans,
        completedPlans: plans.filter((p) => p.progress.remainingCount === 0),
        unbilledMSI,
        revolving,
        /** Interés estimado del mes si sólo se cubre el pago mínimo del último estado. */
        interestIfMinimum: currentLatest ? estimateMonthlyInterest(toDecimal(currentLatest.noInterestPayment).minus(toDecimal(currentLatest.minimumPayment)), card.annualInterestRate) : ZERO,
      };
    }),
  );
}

export type CreditCardSummary = Awaited<ReturnType<typeof listCreditCards>>[number];

/** Obligaciones futuras por mes: mensualidades MSI programadas por tarjeta. */
export function futureInstallmentsByMonth(cards: CreditCardSummary[], today: Date, months = 12) {
  const end = addMonths(startOfMonth(today), months);
  const map = new Map<string, Decimal>();
  for (const card of cards) {
    for (const plan of card.plans) {
      for (const inst of plan.schedule) {
        if (inst.dueDate <= today || inst.dueDate >= end) continue;
        const key = monthKey(inst.dueDate);
        map.set(key, (map.get(key) ?? ZERO).plus(inst.amount));
      }
    }
  }
  return map;
}
