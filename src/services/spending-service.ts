import "server-only";
import { db } from "@/lib/db";
import { addDays, diffDays, endOfMonth, toISODate } from "@/lib/dates";
import { occurrencesBetween, type RecurrenceFrequency } from "@/lib/finance/recurrence";
import { daysToCover, inferPayFrequency, nextPayDate, PAY_FREQUENCY_LABEL, payDays, type PayFrequency, previousPayDate } from "@/lib/finance/pay-cycle";
import { Decimal, sumBy, toDecimal, ZERO } from "@/lib/money";
import { listAccountsWithBalances } from "@/services/account-service";
import { monthlyEquivalent } from "@/services/recurring-service";
import { type Obligation, upcomingObligations } from "@/services/obligations-service";

/** Cuentas con las que se paga el día a día. Ahorro, inversión y cuentas de metas quedan apartadas. */
const EVERYDAY_TYPES = new Set(["CHECKING", "CASH", "DIGITAL"]);
const PAY_FREQUENCIES = new Set<string>(["WEEKLY", "BIWEEKLY", "SEMIMONTHLY", "MONTHLY"]);
const PAYROLL_CATEGORY = /salario|n[oó]mina|sueldo/i;

export interface PayCycle {
  /** De dónde sale la fecha: regla recurrente, historial de depósitos o fin de mes (sin nómina detectada). */
  source: "rule" | "history" | "month_end";
  frequency: PayFrequency | null;
  frequencyLabel: string | null;
  lastPayday: Date;
  nextPayday: Date;
  expectedAmount: Decimal | null;
}

/**
 * Ciclo de nómina vigente. Prioridad:
 *  1. Regla recurrente de ingreso (la de mayor monto mensual) en una cuenta de uso diario.
 *  2. Depósitos de nómina de los últimos 120 días (categoría Salario/Nómina), si hay 3 o más.
 *  3. Fin de mes.
 */
export async function currentPayCycle(userId: string, today: Date): Promise<PayCycle> {
  const rules = await db.recurringTransaction.findMany({
    where: { userId, isActive: true, type: "INCOME", account: { type: { in: ["CHECKING", "CASH", "DIGITAL"] } } },
  });
  const payRules = rules.filter((r) => PAY_FREQUENCIES.has(r.frequency)).sort((a, b) => monthlyEquivalent(b).comparedTo(monthlyEquivalent(a)));
  const rule = payRules[0];
  if (rule) {
    const freq = rule.frequency as PayFrequency;
    const next = occurrencesBetween({ ...rule, frequency: rule.frequency as RecurrenceFrequency }, addDays(today, 1), addDays(today, 70))[0];
    if (next) {
      const past = occurrencesBetween({ ...rule, frequency: rule.frequency as RecurrenceFrequency }, addDays(today, -70), today);
      return {
        source: "rule",
        frequency: freq,
        frequencyLabel: PAY_FREQUENCY_LABEL[freq],
        lastPayday: past[past.length - 1] ?? previousPayDate(next, freq),
        nextPayday: next,
        expectedAmount: toDecimal(rule.amount),
      };
    }
  }

  const deposits = await db.transaction.findMany({
    where: {
      userId,
      type: "INCOME",
      isExtraordinary: false,
      status: { not: "VOID" },
      date: { gte: addDays(today, -120), lte: today },
      OR: [{ category: { name: { contains: "Salario", mode: "insensitive" } } }, { subcategory: { name: { contains: "mina", mode: "insensitive" } } }, { description: { contains: "mina", mode: "insensitive" } }],
    },
    select: { date: true, amount: true, category: { select: { name: true } }, description: true },
    orderBy: { date: "asc" },
  });
  const payroll = deposits.filter((d) => PAYROLL_CATEGORY.test(d.category?.name ?? "") || PAYROLL_CATEGORY.test(d.description));
  const freq = inferPayFrequency(payroll.map((d) => d.date));
  if (freq) {
    const days = payDays(payroll.map((d) => d.date));
    const last = days[days.length - 1];
    // Monto típico: mediana de los últimos 3 pagos (sumando depósitos del mismo pago).
    const amounts = days.slice(-3).map((day) => sumBy(payroll.filter((p) => Math.abs(diffDays(p.date, day)) <= 3), (p) => p.amount));
    const sorted = amounts.sort((a, b) => a.comparedTo(b));
    return {
      source: "history",
      frequency: freq,
      frequencyLabel: PAY_FREQUENCY_LABEL[freq],
      lastPayday: last,
      nextPayday: nextPayDate(last, freq, today),
      expectedAmount: sorted[Math.floor(sorted.length / 2)] ?? null,
    };
  }

  const end = endOfMonth(today);
  const next = end > today ? end : endOfMonth(addDays(today, 1));
  return { source: "month_end", frequency: null, frequencyLabel: null, lastPayday: endOfMonth(addDays(next, -32)), nextPayday: next, expectedAmount: null };
}

export interface Commitment {
  key: string;
  title: string;
  detail: string;
  date: string;
  amount: string;
  href: string;
  kind: Obligation["kind"];
}

/**
 * "¿Cuánto puedo gastar?" hasta la próxima nómina.
 *
 *  disponible   = saldo de cuentas de uso diario, incluyendo movimientos pendientes ya registrados
 *  comprometido = pagos que salen de esas cuentas antes de la nómina: tarjetas (lo que falta para no
 *                 pagar intereses), préstamos, gastos recurrentes y ahorro programado
 *  libre        = disponible − comprometido;  por día = libre / días que faltan
 *
 * Los cargos recurrentes que van a una tarjeta no se cuentan aparte: se pagan con la tarjeta.
 */
export async function getSpendingPower(userId: string, today: Date) {
  const [cycle, accounts, goalAccounts] = await Promise.all([
    currentPayCycle(userId, today),
    listAccountsWithBalances(userId),
    db.savingsGoal.findMany({ where: { userId, status: { not: "ACHIEVED" }, accountId: { not: null } }, select: { accountId: true } }),
  ]);
  const goalIds = new Set(goalAccounts.map((g) => g.accountId!));
  const everyday = accounts.filter((a) => a.status === "ACTIVE" && EVERYDAY_TYPES.has(a.type) && !goalIds.has(a.id));
  const everydayIds = new Set(everyday.map((a) => a.id));
  const reserved = accounts.filter((a) => a.status === "ACTIVE" && !a.isLiability && !everydayIds.has(a.id));
  const cards = accounts.filter((a) => a.status === "ACTIVE" && a.creditCard);

  const bankBalance = sumBy(everyday, (a) => a.balance);
  // Los ingresos pendientes (p. ej. la nómina programada) no se gastan hasta que confirmes que llegaron;
  // los gastos pendientes sí se restan.
  const pendingIncome = await db.transaction.aggregate({
    where: { userId, status: "PENDING", type: { in: ["INCOME", "REFUND"] }, accountId: { in: everyday.map((a) => a.id) } },
    _sum: { amount: true },
  });
  const unconfirmedIncome = toDecimal(pendingIncome._sum.amount);
  const available = sumBy(everyday, (a) => a.projectedBalance).minus(unconfirmedIncome);
  const pendingNet = available.minus(bankBalance);

  const days = daysToCover(today, cycle.nextPayday);
  const obligations = await upcomingObligations(userId, today, Math.max(days - 1, 0));
  const before = obligations.filter((o) => o.date < cycle.nextPayday);
  const commitments = before.filter((o) => {
    if (o.kind === "card") return true;
    if (o.kind === "loan") return !o.fromAccountId || everydayIds.has(o.fromAccountId);
    // Recurrentes: sólo lo que sale de cuentas de uso diario hacia fuera de ellas.
    if (!o.fromAccountId || !everydayIds.has(o.fromAccountId)) return false;
    return !o.toAccountId || !everydayIds.has(o.toAccountId);
  });
  const committed = sumBy(commitments, (c) => c.amount);
  const free = available.minus(committed);
  const perDay = Decimal.max(free, ZERO).dividedBy(days);

  // Gasto del ciclo (desde el último día de pago): compras con cualquier cuenta, menos reembolsos.
  const cycleStart = cycle.lastPayday;
  const elapsed = Math.max(diffDays(cycleStart, today) + 1, 1);
  const [spent, variableSpent, refunds] = await Promise.all([
    db.transaction.aggregate({ where: { userId, type: "EXPENSE", status: { in: ["CLEARED", "PENDING"] }, date: { gte: cycleStart, lte: today } }, _sum: { amount: true } }),
    db.transaction.aggregate({ where: { userId, type: "EXPENSE", status: { in: ["CLEARED", "PENDING"] }, recurringTransactionId: null, debtPaymentId: null, installment: null, date: { gte: cycleStart, lte: today } }, _sum: { amount: true } }),
    db.transaction.aggregate({ where: { userId, type: "REFUND", status: { in: ["CLEARED", "PENDING"] }, date: { gte: cycleStart, lte: today } }, _sum: { amount: true } }),
  ]);
  const cycleSpent = Decimal.max(toDecimal(spent._sum.amount).minus(toDecimal(refunds._sum.amount)), ZERO);
  const variable = Decimal.max(toDecimal(variableSpent._sum.amount).minus(toDecimal(refunds._sum.amount)), ZERO);
  // Ritmo diario de gasto variable; se proyecta sólo con al menos 3 días de ciclo para no exagerar.
  const pace = elapsed >= 3 && variable.greaterThan(0) ? variable.dividedBy(elapsed) : null;
  const projectedAtPayday = pace ? free.minus(pace.times(days)) : null;
  const cycleLength = Math.max(diffDays(cycleStart, cycle.nextPayday), 1);

  return {
    cycle: {
      source: cycle.source,
      frequencyLabel: cycle.frequencyLabel,
      lastPayday: toISODate(cycle.lastPayday),
      nextPayday: toISODate(cycle.nextPayday),
      expectedAmount: cycle.expectedAmount?.toFixed(2) ?? null,
      daysLeft: days,
      elapsedDays: Math.min(elapsed, cycleLength),
      lengthDays: cycleLength,
    },
    bankBalance: bankBalance.toFixed(2),
    pendingNet: pendingNet.toFixed(2),
    unconfirmedIncome: unconfirmedIncome.toFixed(2),
    available: available.toFixed(2),
    committed: committed.toFixed(2),
    free: free.toFixed(2),
    perDay: perDay.toFixed(2),
    commitments: commitments.map<Commitment>((c) => ({ key: c.key, title: c.title, detail: c.detail, date: toISODate(c.date), amount: c.amount.toFixed(2), href: c.href, kind: c.kind })),
    cycleSpent: cycleSpent.toFixed(2),
    pace: pace?.toFixed(2) ?? null,
    projectedAtPayday: projectedAtPayday?.toFixed(2) ?? null,
    reserved: sumBy(reserved, (a) => a.balance).toFixed(2),
    creditAvailable: sumBy(cards, (a) => Decimal.max(a.creditCard!.available, ZERO)).toFixed(2),
    everydayAccounts: everyday.map((a) => ({ id: a.id, name: a.name, color: a.color, balance: a.projectedBalance.toFixed(2) })),
    hasAccounts: everyday.length > 0,
  };
}

export type SpendingPower = Awaited<ReturnType<typeof getSpendingPower>>;
