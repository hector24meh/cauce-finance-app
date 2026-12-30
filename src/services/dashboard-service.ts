import "server-only";
import { db } from "@/lib/db";
import { addDays, addMonths, diffDays, endOfMonth, minDate, monthKeysBetween, startOfMonth } from "@/lib/dates";
import { debtServiceRatio, leverageRatio, liquidityMonths, savingsCapacity, savingsRate } from "@/lib/finance/metrics";
import { Decimal, moneyToString, percentChange, sumBy, ZERO } from "@/lib/money";
import type { ResolvedPeriod } from "@/lib/period";
import { expenseByCategoryMonth, monthlyDebtService, monthlyIncomeExpense } from "@/repositories/ledger-repository";
import { balanceSheet, listAccountsWithBalances } from "@/services/account-service";
import { dailyBalanceSeries, netWorthHistory } from "@/services/balance-history-service";

export interface KpiDTO {
  value: string;
  previous: string | null;
  changePct: string | null;
  /** Diferencia absoluta (p. ej. puntos porcentuales para tasas). */
  delta: string | null;
  interpretation: string;
}

function kpi(current: Decimal | null, previous: Decimal | null, interpretation: string): KpiDTO {
  return {
    value: current === null ? "" : current.toFixed(2),
    previous: previous === null ? null : previous.toFixed(2),
    changePct: current !== null && previous !== null ? (percentChange(current, previous)?.toFixed(1) ?? null) : null,
    delta: current !== null && previous !== null ? current.minus(previous).toFixed(2) : null,
    interpretation,
  };
}

function interpretSavingsRate(rate: Decimal | null): string {
  if (rate === null) return "Sin ingresos en el periodo";
  if (rate.gte(20)) return "Excelente: ahorras 20 % o más";
  if (rate.gte(10)) return "Saludable; la meta recomendada es 20 %";
  if (rate.gte(0)) return "Ajustado: poco margen de ahorro";
  return "Gastas más de lo que ingresas";
}

function interpretLeverage(ratio: Decimal | null): string {
  if (ratio === null) return "Sin activos registrados";
  if (ratio.lte(30)) return "Bajo: pasivos controlados";
  if (ratio.lte(50)) return "Moderado";
  return "Alto: los pasivos pesan sobre tu patrimonio";
}

/** Promedios mensuales de los últimos `months` meses completos previos a `asOf`. */
async function trailingAverages(userId: string, asOf: Date, months = 6) {
  const to = endOfMonth(addMonths(startOfMonth(asOf), -1));
  const from = startOfMonth(addMonths(to, -(months - 1)));
  const [ie, byCat, essentialCats, debt] = await Promise.all([
    monthlyIncomeExpense(userId, { from, to }),
    expenseByCategoryMonth(userId, { from, to }),
    db.category.findMany({ where: { userId, isEssential: true }, select: { id: true } }),
    monthlyDebtService(userId, from, to),
  ]);
  const monthsWithData = Math.max(ie.length, 1);
  const essentialIds = new Set(essentialCats.map((c) => c.id));
  const regularIncome = sumBy(ie, (m) => m.income.minus(m.extraordinaryIncome)).dividedBy(monthsWithData);
  const expense = sumBy(ie, (m) => m.expense).dividedBy(monthsWithData);
  const essential = sumBy(byCat.filter((c) => c.categoryId && essentialIds.has(c.categoryId)), (c) => c.total).dividedBy(monthsWithData);
  const debtService = sumBy(debt.values(), (v) => v).dividedBy(monthsWithData);
  return { regularIncome, expense, essential, debtService, months: ie.length };
}

export async function getDashboard(userId: string, period: ResolvedPeriod, today: Date) {
  const filter = { accountId: period.accountId, categoryId: period.categoryId };
  const trendTo = endOfMonth(period.to);
  const trendFrom = startOfMonth(addMonths(trendTo, -11));

  const [current, previous, trend, sheet, previousSheet, categories, catTotals, avgs, debtThis, accounts, nwHistory] = await Promise.all([
    monthlyIncomeExpense(userId, { from: period.from, to: period.to, ...filter }),
    monthlyIncomeExpense(userId, { from: period.previousFrom, to: period.previousTo, ...filter }),
    monthlyIncomeExpense(userId, { from: trendFrom, to: trendTo, ...filter }),
    balanceSheet(userId, period.asOf),
    balanceSheet(userId, period.previousTo),
    db.category.findMany({ where: { userId }, select: { id: true, name: true, color: true, kind: true } }),
    expenseByCategoryMonth(userId, { from: period.from, to: period.to, ...filter }),
    trailingAverages(userId, today),
    monthlyDebtService(userId, period.from, period.to),
    listAccountsWithBalances(userId),
    netWorthHistory(userId, trendFrom, minDate(trendTo, today)),
  ]);

  const income = sumBy(current, (m) => m.income);
  const expense = sumBy(current, (m) => m.expense);
  const prevIncome = sumBy(previous, (m) => m.income);
  const prevExpense = sumBy(previous, (m) => m.expense);
  const rate = savingsRate(income, expense);
  const prevRate = savingsRate(prevIncome, prevExpense);
  const leverage = leverageRatio(sheet.totalLiabilities, sheet.totalAssets);
  const prevLeverage = leverageRatio(previousSheet.totalLiabilities, previousSheet.totalAssets);
  const debtServicePeriod = sumBy(debtThis.values(), (v) => v);
  const dsr = debtServiceRatio(debtServicePeriod, income);
  const coverage = liquidityMonths(sheet.liquidAssets, avgs.expense);
  const capacity = savingsCapacity(avgs.regularIncome, avgs.essential, avgs.debtService);

  const kpis = {
    income: kpi(income, prevIncome, income.isZero() ? "Sin ingresos registrados" : `vs. ${period.previousLabel}`),
    expense: kpi(expense, prevExpense, `vs. ${period.previousLabel}`),
    balance: kpi(income.minus(expense), prevIncome.minus(prevExpense), income.minus(expense).isNegative() ? "Déficit en el periodo" : "Superávit en el periodo"),
    netWorth: kpi(sheet.netWorth, previousSheet.netWorth, "Activos − pasivos"),
    savingsRate: kpi(rate, prevRate, interpretSavingsRate(rate)),
    liquidity: kpi(sheet.liquidAssets, previousSheet.liquidAssets, coverage ? `Cubre ${coverage.toFixed(1)} meses de gasto promedio` : "Sin gasto promedio para comparar"),
    leverage: kpi(leverage, prevLeverage, `${interpretLeverage(leverage)}${dsr ? ` · servicio de deuda ${dsr.toFixed(0)} % del ingreso` : ""}`),
    savingsCapacity: kpi(capacity, null, avgs.months ? `Ingreso regular − gasto esencial − deuda (promedio ${avgs.months} m)` : "Se necesita historial"),
  };

  const months = monthKeysBetween(trendFrom, trendTo);
  const trendMap = new Map(trend.map((t) => [t.month, t]));
  const incomeExpenseSeries = months.map((m) => {
    const t = trendMap.get(m);
    return { month: m, income: moneyToString(t?.income ?? ZERO), expense: moneyToString(t?.expense ?? ZERO) };
  });

  const catById = new Map(categories.map((c) => [c.id, c]));
  const catAgg = new Map<string, Decimal>();
  for (const c of catTotals) catAgg.set(c.categoryId ?? "none", (catAgg.get(c.categoryId ?? "none") ?? ZERO).plus(c.total));
  const totalExpense = sumBy(catAgg.values(), (v) => v);
  const expenseByCategory = [...catAgg.entries()]
    .filter(([, v]) => v.greaterThan(0))
    .sort((a, b) => b[1].comparedTo(a[1]))
    .map(([id, v]) => ({
      id,
      name: catById.get(id)?.name ?? "Sin categoría",
      color: catById.get(id)?.color ?? "#8A8F98",
      total: moneyToString(v),
      share: totalExpense.isZero() ? "0" : v.dividedBy(totalExpense).times(100).toFixed(1),
    }));

  // Evolución del saldo disponible: cuentas líquidas (o la cuenta filtrada) durante el periodo.
  const scope = accounts.filter((a) => (period.accountId ? a.id === period.accountId : a.isLiquid));
  const balanceFrom = diffDays(period.from, period.asOf) < 29 ? addDays(period.asOf, -29) : period.from;
  const balanceSeries = await dailyBalanceSeries(userId, scope.map((a) => ({ id: a.id, initialBalance: a.effectiveInitial })), balanceFrom, period.asOf);

  return {
    kpis,
    incomeExpenseSeries,
    expenseByCategory,
    balanceSeries: balanceSeries.map((p) => ({ date: p.date, balance: moneyToString(p.balance) })),
    netWorthSeries: nwHistory.map((p) => ({ month: p.month, netWorth: moneyToString(p.netWorth), assets: moneyToString(p.assets), liabilities: moneyToString(p.liabilities) })),
    balanceScopeLabel: period.accountId ? (scope[0]?.name ?? "Cuenta") : "Cuentas líquidas",
    hasData: trend.length > 0 || accounts.length > 0,
    averages: { regularIncome: moneyToString(avgs.regularIncome), expense: moneyToString(avgs.expense), essential: moneyToString(avgs.essential), debtService: moneyToString(avgs.debtService) },
    sheet: { liquidAssets: moneyToString(sheet.liquidAssets), totalLiabilities: moneyToString(sheet.totalLiabilities), totalAssets: moneyToString(sheet.totalAssets) },
  };
}

export type DashboardData = Awaited<ReturnType<typeof getDashboard>>;

/** Lo que aún no se refleja en el resumen: movimientos pendientes y avisos de correo por revisar. */
export async function pendingWork(userId: string) {
  const [pending, inbox] = await Promise.all([
    db.transaction.groupBy({ by: ["type"], where: { userId, status: "PENDING" }, _count: true, _sum: { amount: true } }),
    db.emailMessage.count({ where: { userId, status: { in: ["PENDING_REVIEW", "UNPARSED"] } } }),
  ]);
  const sumOf = (types: string[]) => pending.filter((p) => types.includes(p.type)).reduce((a, p) => a.plus(p._sum.amount?.toString() ?? "0"), ZERO);
  return {
    count: pending.reduce((a, p) => a + p._count, 0),
    expense: moneyToString(sumOf(["EXPENSE"])),
    income: moneyToString(sumOf(["INCOME", "REFUND"])),
    inbox,
  };
}

/** Últimos movimientos registrados (para el inicio). */
export async function recentActivity(userId: string, limit = 6) {
  const rows = await db.transaction.findMany({
    where: { userId, status: { not: "VOID" } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: {
      id: true,
      date: true,
      description: true,
      amount: true,
      type: true,
      status: true,
      account: { select: { name: true } },
      destinationAccount: { select: { name: true } },
      category: { select: { name: true, color: true } },
    },
  });
  return rows.map((r) => ({ ...r, amount: moneyToString(r.amount) }));
}
