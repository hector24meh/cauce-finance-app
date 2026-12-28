import "server-only";
import { db } from "@/lib/db";
import { addMonths, endOfMonth, monthKey, monthKeysBetween, startOfMonth } from "@/lib/dates";
import {
  categoryGrowth,
  coefficientOfVariation,
  concentration,
  detectOutliers,
  detectRecurring,
  linearRegression,
  seasonalityIndex,
  trendOf,
} from "@/lib/finance/analytics";
import { computeHealthScore, mergeScoreConfig, type ScoreInputs } from "@/lib/finance/health-score";
import { debtCapacity } from "@/lib/finance/metrics";
import { Decimal, toDecimal, ZERO } from "@/lib/money";
import { expenseByCategoryMonth, monthlyDebtService, monthlyIncomeExpense } from "@/repositories/ledger-repository";
import { netWorthHistory } from "@/services/balance-history-service";
import { listCreditCards } from "@/services/credit-card-service";
import { listDebts } from "@/services/debt-service";

const n = (d: Decimal | null | undefined) => (d ? d.toNumber() : 0);

/** Serie mensual base (últimos `months` meses completos + mes en curso) con todas las métricas. */
async function monthlyBase(userId: string, today: Date, months: number) {
  const from = startOfMonth(addMonths(today, -(months - 1)));
  const keys = monthKeysBetween(from, today);
  const [ie, debt, nw, byCat, essential, budgets, emergency] = await Promise.all([
    monthlyIncomeExpense(userId, { from, to: today }),
    monthlyDebtService(userId, from, today),
    netWorthHistory(userId, addMonths(from, -6), today),
    expenseByCategoryMonth(userId, { from, to: today }),
    db.category.findMany({ where: { userId, isEssential: true }, select: { id: true } }),
    db.budget.findMany({ where: { userId, period: "MONTHLY" }, include: { items: true } }),
    db.goalContribution.findMany({ where: { userId, goal: { kind: "EMERGENCY_FUND" } }, select: { date: true, amount: true } }),
  ]);
  const ieMap = new Map(ie.map((m) => [m.month, m]));
  const nwMap = new Map(nw.map((p) => [p.month, p]));
  const essentialIds = new Set(essential.map((c) => c.id));
  const catMonth = new Map<string, Map<string, Decimal>>();
  for (const c of byCat) {
    const m = catMonth.get(c.month) ?? new Map<string, Decimal>();
    m.set(c.categoryId ?? "none", (m.get(c.categoryId ?? "none") ?? ZERO).plus(c.total));
    catMonth.set(c.month, m);
  }
  const budgetByMonth = new Map(budgets.map((b) => [`${b.year}-${String(b.month).padStart(2, "0")}`, b]));

  const rows = keys.map((month) => {
    const m = ieMap.get(month);
    const cats = catMonth.get(month) ?? new Map<string, Decimal>();
    const essentialSpend = [...cats.entries()].filter(([id]) => essentialIds.has(id)).reduce((a, [, v]) => a.plus(v), ZERO);
    const budget = budgetByMonth.get(month);
    let budgeted = ZERO;
    let within = ZERO;
    if (budget) {
      for (const item of budget.items) {
        const spent = Decimal.max(cats.get(item.categoryId) ?? ZERO, ZERO);
        budgeted = budgeted.plus(spent);
        within = within.plus(Decimal.min(spent, toDecimal(item.limit)));
      }
    }
    const monthEnd = endOfMonth(new Date(`${month}-01T00:00:00Z`));
    const emergencyFund = emergency.filter((c) => c.date <= monthEnd).reduce((a, c) => a.plus(c.amount), ZERO);
    return {
      month,
      income: m?.income ?? ZERO,
      regularIncome: (m?.income ?? ZERO).minus(m?.extraordinaryIncome ?? ZERO),
      expense: m?.expense ?? ZERO,
      debtService: debt.get(month) ?? ZERO,
      essential: essentialSpend,
      budgetAdherence: budget && budgeted.greaterThan(0) ? within.dividedBy(budgeted).times(100) : null,
      netWorth: nwMap.get(month)?.netWorth ?? ZERO,
      liquid: nwMap.get(month)?.liquid ?? ZERO,
      cardDebt: nwMap.get(month)?.cardDebt ?? ZERO,
      emergencyFund,
      categories: cats,
    };
  });
  return { rows, nwMap, hasEmergencyGoal: emergency.length > 0 };
}

type BaseRow = Awaited<ReturnType<typeof monthlyBase>>["rows"][number];

/** Insumos del score para la ventana de 6 meses que termina en el índice `end` (inclusive). */
function scoreInputsAt(rows: BaseRow[], end: number, nwMap: Map<string, { netWorth: Decimal }>, hasEmergencyGoal: boolean, monthlyLoanPayments: Decimal): ScoreInputs {
  const window = rows.slice(Math.max(0, end - 5), end + 1);
  if (window.length < 3) return {};
  const income = window.reduce((a, r) => a.plus(r.income), ZERO);
  const regular = window.map((r) => n(r.regularIncome));
  const expense = window.reduce((a, r) => a.plus(r.expense), ZERO);
  const debtService = window.reduce((a, r) => a.plus(r.debtService), ZERO);
  const essentialAvg = window.reduce((a, r) => a.plus(r.essential), ZERO).dividedBy(window.length);
  const adherence = window.map((r) => r.budgetAdherence).filter((v): v is Decimal => v !== null);
  const last = rows[end];
  const shortTerm = last.cardDebt.plus(monthlyLoanPayments);
  const sixAgo = nwMap.get(monthKey(addMonths(new Date(`${last.month}-01T00:00:00Z`), -6)));
  const avgIncome = income.dividedBy(window.length);
  return {
    savingsRate: income.isZero() ? null : n(income.minus(expense).dividedBy(income).times(100)),
    debtService: income.isZero() ? null : n(debtService.dividedBy(income).times(100)),
    liquidity: shortTerm.isZero() ? (last.liquid.greaterThan(0) ? 99 : null) : n(last.liquid.dividedBy(shortTerm)),
    emergencyFund: hasEmergencyGoal && essentialAvg.greaterThan(0) ? n(last.emergencyFund.dividedBy(essentialAvg)) : null,
    budgetAdherence: adherence.length ? adherence.reduce((a, b) => a + n(b), 0) / adherence.length : null,
    incomeStability: regular.every((v) => v === 0) ? null : coefficientOfVariation(regular) * 100,
    netWorthTrend: sixAgo && avgIncome.greaterThan(0) ? n(last.netWorth.minus(sixAgo.netWorth).dividedBy(avgIncome.times(6)).times(100)) : null,
  };
}

export async function getHealthScore(userId: string, today: Date) {
  const [{ rows, nwMap, hasEmergencyGoal }, debts, user] = await Promise.all([
    monthlyBase(userId, today, 18),
    listDebts(userId, today),
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { scoreConfig: true } }),
  ]);
  const config = mergeScoreConfig(user.scoreConfig);
  const loanMonthly = debts.filter((d) => d.status === "ACTIVE").reduce((a, d) => a.plus(d.frequency === "MONTHLY" ? d.paymentAmount : d.paymentAmount.times(d.frequency === "WEEKLY" ? 52 : 26).dividedBy(12)), ZERO);
  // El mes en curso está incompleto: el score actual usa los meses cerrados.
  const lastClosed = rows.length - 2;
  const current = computeHealthScore(scoreInputsAt(rows, lastClosed, nwMap, hasEmergencyGoal, loanMonthly), config);
  const history = rows
    .map((r, i) => ({ month: r.month, score: i >= 5 && i <= lastClosed ? computeHealthScore(scoreInputsAt(rows, i, nwMap, hasEmergencyGoal, loanMonthly), config).score : null }))
    .filter((h) => h.score !== null)
    .slice(-12);
  return { current, history, config, basedOn: rows[lastClosed]?.month ?? null };
}

export async function getAnalytics(userId: string, today: Date) {
  const { rows } = await monthlyBase(userId, today, 24);
  const closed = rows.slice(0, -1).filter((r) => !r.income.isZero() || !r.expense.isZero());
  const [categories, expenseTxs, cards, debts] = await Promise.all([
    db.category.findMany({ where: { userId }, select: { id: true, name: true, color: true } }),
    db.transaction.findMany({
      where: { userId, type: "EXPENSE", status: "CLEARED", debtPaymentId: null, date: { gte: startOfMonth(addMonths(today, -12)) } },
      select: { id: true, date: true, description: true, amount: true, categoryId: true, category: { select: { name: true, isEssential: true } } },
      orderBy: { date: "asc" },
    }),
    listCreditCards(userId, today),
    listDebts(userId, today),
  ]);
  const catName = new Map(categories.map((c) => [c.id, c]));
  const simple = expenseTxs.map((t) => ({ id: t.id, date: t.date, description: t.description, amount: t.amount, categoryId: t.categoryId, categoryName: t.category?.name ?? null, essential: t.category?.isEssential ?? false }));

  const expenseSeries = closed.map((r) => n(r.expense));
  const incomeSeries = closed.map((r) => n(r.income));
  const savingsRates = closed.map((r) => ({ month: r.month, rate: r.income.isZero() ? null : n(r.income.minus(r.expense).dividedBy(r.income).times(100)) }));

  // Comparación mensual y anual (último mes cerrado).
  const last = closed.at(-1);
  const prev = closed.at(-2);
  const yearAgo = last ? closed.find((r) => r.month === monthKey(addMonths(new Date(`${last.month}-01T00:00:00Z`), -12))) : undefined;
  const compare = (a?: BaseRow, b?: BaseRow) =>
    a && b ? { income: [a.income, b.income], expense: [a.expense, b.expense], balance: [a.income.minus(a.expense), b.income.minus(b.expense)] } : null;

  // Crecimiento por categoría (últimos 3 vs. 3 anteriores) y concentración del último trimestre.
  const perCategory = new Map<string, number[]>();
  for (const r of closed) {
    for (const c of categories) {
      const v = n(r.categories.get(c.id));
      perCategory.set(c.id, [...(perCategory.get(c.id) ?? []), v]);
    }
  }
  const growth = categoryGrowth(perCategory, 3)
    .filter((g) => g.recentAverage >= 200 || g.previousAverage >= 200)
    .map((g) => ({ ...g, name: catName.get(g.categoryId)?.name ?? "—", color: catName.get(g.categoryId)?.color ?? "#8A8F98" }));
  const lastQuarter = closed.slice(-3);
  const quarterTotals = categories.map((c) => ({ id: c.id, name: c.name, color: c.color, total: lastQuarter.reduce((a, r) => a + n(r.categories.get(c.id)), 0) })).filter((c) => c.total > 0).sort((a, b) => b.total - a.total);
  const conc = concentration(quarterTotals.map((c) => c.total));

  // Proyección del patrimonio neto (regresión lineal sobre los últimos 12 cierres).
  const nwValues = closed.slice(-12).map((r) => n(r.netWorth));
  const nwReg = linearRegression(nwValues);
  const nwProjection = Array.from({ length: 12 }, (_, i) => ({
    month: monthKey(addMonths(new Date(`${closed.at(-1)?.month ?? monthKey(today)}-01T00:00:00Z`), i + 1)),
    value: nwReg.predict(nwValues.length + i),
  }));

  // Capacidad de endeudamiento.
  const recent = closed.slice(-6);
  const avgIncome = recent.reduce((a, r) => a.plus(r.regularIncome), ZERO).dividedBy(Math.max(recent.length, 1));
  const avgExpense = recent.reduce((a, r) => a.plus(r.expense), ZERO).dividedBy(Math.max(recent.length, 1));
  const currentDebtPayments = debts.filter((d) => d.status === "ACTIVE").reduce((a, d) => a.plus(d.paymentAmount), ZERO).plus(cards.reduce((a, c) => a.plus(c.latestStatement?.minimumPayment ?? ZERO), ZERO));
  // El gasto promedio ya incluye los intereses de deudas; el capital no, así que se resta aparte.
  const avgPrincipal = recent.reduce((a, r) => a.plus(r.debtService), ZERO).dividedBy(Math.max(recent.length, 1));
  const capacity = debtCapacity(avgIncome, avgExpense.plus(avgPrincipal), currentDebtPayments);

  return {
    months: closed.map((r) => ({ month: r.month, income: r.income.toFixed(2), expense: r.expense.toFixed(2), netWorth: r.netWorth.toFixed(2) })),
    expenseTrend: trendOf(expenseSeries.slice(-12)),
    incomeTrend: trendOf(incomeSeries.slice(-12)),
    seasonality: seasonalityIndex(closed.slice(-24).map((r) => ({ month: r.month, value: n(r.expense) }))),
    savingsRates,
    recurring: detectRecurring(simple, today),
    outliers: detectOutliers(simple).slice(0, 10),
    monthOverMonth: compare(last, prev),
    yearOverYear: compare(last, yearAgo),
    lastMonth: last?.month ?? null,
    growth,
    concentration: { ...conc, categories: quarterTotals.slice(0, 6) },
    nwProjection,
    nwTrendR2: nwReg.r2,
    capacity: { monthly: capacity, avgIncome, avgExpense, currentDebtPayments, ratio: avgIncome.isZero() ? null : currentDebtPayments.dividedBy(avgIncome).times(100) },
  };
}
