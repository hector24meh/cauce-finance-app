import "server-only";
import { db } from "@/lib/db";
import { minDate, monthRange, parseISODate, previousMonth } from "@/lib/dates";
import { budgetLine } from "@/lib/finance/budget";
import { savingsRate } from "@/lib/finance/metrics";
import { Decimal, sumBy, toDecimal, ZERO } from "@/lib/money";
import { formatMonth } from "@/lib/format";
import { expenseByCategoryMonth, monthlyIncomeExpense } from "@/repositories/ledger-repository";
import { balanceSheet, listAccountsWithBalances } from "@/services/account-service";
import { listDebts } from "@/services/debt-service";
import { listGoalsWithProgress } from "@/services/goal-service";
import { getHealthScore } from "@/services/analytics-service";

/** Reporte mensual consolidado (fuente única para la vista, PDF, Excel y CSV). */
export async function monthlyReport(userId: string, year: number, month: number, today: Date) {
  const { start, end } = monthRange(year, month);
  const prev = previousMonth(year, month);
  const pr = monthRange(prev.year, prev.month);
  const asOf = minDate(end, today);
  const [cur, before, byCat, categories, budget, sheet, accounts, topExpenses, debts, goals] = await Promise.all([
    monthlyIncomeExpense(userId, { from: start, to: end }),
    monthlyIncomeExpense(userId, { from: pr.start, to: pr.end }),
    expenseByCategoryMonth(userId, { from: start, to: end }),
    db.category.findMany({ where: { userId }, select: { id: true, name: true, color: true } }),
    db.budget.findUnique({ where: { userId_period_year_month: { userId, period: "MONTHLY", year, month } }, include: { items: true } }),
    balanceSheet(userId, asOf),
    listAccountsWithBalances(userId, { includeArchived: true, asOf }),
    db.transaction.findMany({
      where: { userId, type: "EXPENSE", status: "CLEARED", date: { gte: start, lte: end } },
      orderBy: { amount: "desc" },
      take: 10,
      select: { date: true, description: true, amount: true, category: { select: { name: true } }, account: { select: { name: true } } },
    }),
    listDebts(userId, asOf),
    listGoalsWithProgress(userId, asOf),
  ]);
  const income = cur[0]?.income ?? ZERO;
  const expense = cur[0]?.expense ?? ZERO;
  const prevIncome = before[0]?.income ?? ZERO;
  const prevExpense = before[0]?.expense ?? ZERO;
  const catName = new Map(categories.map((c) => [c.id, c]));
  const limits = new Map((budget?.items ?? []).map((i) => [i.categoryId, toDecimal(i.limit)]));
  const spent = new Map<string, Decimal>();
  for (const c of byCat) spent.set(c.categoryId ?? "none", (spent.get(c.categoryId ?? "none") ?? ZERO).plus(c.total));
  const ids = new Set([...spent.keys(), ...limits.keys()]);
  const categoriesRows = [...ids]
    .map((id) => {
      const s = spent.get(id) ?? ZERO;
      const limit = limits.get(id) ?? null;
      const line = limit ? budgetLine(limit, s, budget!.alertThreshold) : null;
      return { id, name: catName.get(id)?.name ?? "Sin categoría", color: catName.get(id)?.color ?? "#8A8F98", spent: s, limit, usedPct: line?.usedPct ?? null, status: line?.status ?? null, share: expense.isZero() ? ZERO : s.dividedBy(expense).times(100) };
    })
    .sort((a, b) => b.spent.comparedTo(a.spent));
  return {
    label: formatMonth(year, month),
    period: { start, end, asOf },
    income,
    expense,
    balance: income.minus(expense),
    savingsRate: savingsRate(income, expense),
    previous: { label: formatMonth(prev.year, prev.month), income: prevIncome, expense: prevExpense, balance: prevIncome.minus(prevExpense) },
    extraordinaryIncome: cur[0]?.extraordinaryIncome ?? ZERO,
    categories: categoriesRows,
    budgetTotal: budget ? sumBy(budget.items, (i) => i.limit) : null,
    sheet,
    accounts: accounts.map((a) => ({ name: a.name, type: a.type, balance: a.balance })),
    topExpenses,
    debts: debts.map((d) => ({ name: d.name, outstanding: d.outstanding, payment: d.paymentAmount, rate: d.annualInterestRate, payoff: d.projectedPayoff, status: d.status })),
    goals: goals.map((g) => ({ name: g.name, target: toDecimal(g.targetAmount), accumulated: g.accumulated, progress: g.progress.progressPct, status: g.progress.status, targetDate: g.targetDate })),
  };
}

export type MonthlyReport = Awaited<ReturnType<typeof monthlyReport>>;

export async function financialSummary(userId: string, today: Date) {
  const report = await monthlyReport(userId, today.getUTCFullYear(), today.getUTCMonth() + 1, today);
  const health = await getHealthScore(userId, today);
  return { report, health: health.current };
}

export function parseMonthParam(value: string | undefined, today: Date) {
  if (value && /^\d{4}-\d{2}$/.test(value)) {
    const d = parseISODate(`${value}-01`);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
  }
  return { year: today.getUTCFullYear(), month: today.getUTCMonth() + 1 };
}
