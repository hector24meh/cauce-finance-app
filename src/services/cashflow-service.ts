import "server-only";
import { db } from "@/lib/db";
import { addDays, addMonths, endOfMonth, monthKeysBetween, startOfMonth, toISODate } from "@/lib/dates";
import { Decimal, sumBy, ZERO } from "@/lib/money";
import { monthlyFlowsForAccounts } from "@/repositories/ledger-repository";
import { listAccountsWithBalances } from "@/services/account-service";
import { dailyBalanceSeries } from "@/services/balance-history-service";
import { listCreditCards } from "@/services/credit-card-service";
import { listDebts } from "@/services/debt-service";

export interface ForecastInputsDTO {
  start: string;
  startingBalance: string;
  recurring: { label: string; amount: string; kind: "income" | "expense"; frequency: string; startDate: string; endDate: string | null; monthDays: number[] }[];
  variableMonthlyIncome: string;
  variableMonthlyExpense: string;
  events: { date: string; amount: string; label: string; kind: "card" | "installment" | "loan" | "pending" | "one_time" }[];
}

/** Flujo histórico de liquidez por mes: saldo inicial, entradas, salidas y saldo final. */
export async function historicalCashflow(userId: string, today: Date, months = 12) {
  const accounts = (await listAccountsWithBalances(userId, { includeArchived: true })).filter((a) => a.isLiquid);
  const from = startOfMonth(addMonths(today, -(months - 1)));
  const dayBefore = addDays(from, -1);
  const [flows, opening] = await Promise.all([
    monthlyFlowsForAccounts(userId, accounts.map((a) => a.id), from, today),
    dailyBalanceSeries(userId, accounts.map((a) => ({ id: a.id, initialBalance: a.effectiveInitial })), dayBefore, dayBefore),
  ]);
  const byMonth = new Map(flows.map((f) => [f.month, f]));
  let balance = opening[0]?.balance ?? ZERO;
  return monthKeysBetween(from, today).map((month) => {
    const f = byMonth.get(month) ?? { inflow: ZERO, outflow: ZERO };
    const openingBalance = balance;
    balance = balance.plus(f.inflow).minus(f.outflow);
    return { month, opening: openingBalance, inflow: f.inflow, outflow: f.outflow, net: f.inflow.minus(f.outflow), closing: balance, partial: month === toISODate(today).slice(0, 7) };
  });
}

/**
 * Insumos de la proyección. Se separan los flujos contractuales (tarjetas, MSI, préstamos) de los
 * recurrentes y de una línea base de gasto/ingreso variable, para no contar nada dos veces:
 *  - La línea base excluye movimientos generados por reglas recurrentes, compras a MSI,
 *    intereses/abonos de deudas e ingresos extraordinarios.
 *  - Los cargos a tarjeta futuros se cuentan como salida en su fecha (se pagarán con liquidez);
 *    el saldo ya adeudado se programa en sus fechas límite.
 */
export async function forecastInputs(userId: string, today: Date): Promise<ForecastInputsDTO> {
  const [accounts, rules, cards, debts] = await Promise.all([
    listAccountsWithBalances(userId),
    db.recurringTransaction.findMany({ where: { userId, isActive: true, type: { in: ["INCOME", "EXPENSE"] } } }),
    listCreditCards(userId, today),
    listDebts(userId, today),
  ]);
  const liquid = accounts.filter((a) => a.isLiquid);
  const liquidIds = new Set(liquid.map((a) => a.id));
  const startingBalance = sumBy(liquid, (a) => a.projectedBalance);

  const from = startOfMonth(addMonths(today, -6));
  const to = endOfMonth(addMonths(today, -1));
  const [income, expense] = await Promise.all([
    db.transaction.aggregate({ where: { userId, status: "CLEARED", type: "INCOME", isExtraordinary: false, recurringTransactionId: null, date: { gte: from, lte: to } }, _sum: { amount: true } }),
    db.transaction.aggregate({ where: { userId, status: "CLEARED", type: "EXPENSE", recurringTransactionId: null, debtPaymentId: null, installment: null, date: { gte: from, lte: to } }, _sum: { amount: true } }),
  ]);
  const refunds = await db.transaction.aggregate({ where: { userId, status: "CLEARED", type: "REFUND", date: { gte: from, lte: to } }, _sum: { amount: true } });

  const events: ForecastInputsDTO["events"] = [];
  for (const c of cards) {
    const remaining = c.latestStatement && c.latestStatement.remainingNoInterest.greaterThan(0) ? c.latestStatement.remainingNoInterest : ZERO;
    if (remaining.greaterThan(0)) events.push({ date: toISODate(c.latestStatement!.dueDate), amount: remaining.negated().toFixed(2), label: `${c.name}: estado de cuenta`, kind: "card" });
    const currentCycle = Decimal.max(c.debt.minus(c.unbilledMSI).minus(remaining), ZERO);
    if (currentCycle.greaterThan(0)) events.push({ date: toISODate(c.currentCycle.dueDate), amount: currentCycle.negated().toFixed(2), label: `${c.name}: ciclo en curso`, kind: "card" });
    const billedThrough = c.latestStatement?.dueDate ?? today;
    for (const p of c.plans) for (const i of p.schedule) {
      if (i.dueDate > billedThrough) events.push({ date: toISODate(i.dueDate), amount: i.amount.negated().toFixed(2), label: `MSI ${p.transaction.description}`, kind: "installment" });
    }
  }
  for (const d of debts) for (const r of d.remaining?.rows ?? []) {
    events.push({ date: toISODate(r.date), amount: r.payment.negated().toFixed(2), label: d.name, kind: "loan" });
  }

  return {
    start: toISODate(today),
    startingBalance: startingBalance.toFixed(2),
    recurring: rules
      .filter((r) => r.type === "EXPENSE" || liquidIds.has(r.accountId))
      .map((r) => ({ label: r.description, amount: r.amount.toFixed(2), kind: r.type === "INCOME" ? "income" : "expense", frequency: r.frequency, startDate: toISODate(r.startDate), endDate: r.endDate ? toISODate(r.endDate) : null, monthDays: r.monthDays })),
    variableMonthlyIncome: sumBy([income._sum.amount ?? 0], (v) => v).dividedBy(6).toFixed(2),
    variableMonthlyExpense: Decimal.max(sumBy([expense._sum.amount ?? 0], (v) => v).minus(refunds._sum.amount?.toString() ?? "0"), 0).dividedBy(6).toFixed(2),
    events,
  };
}
