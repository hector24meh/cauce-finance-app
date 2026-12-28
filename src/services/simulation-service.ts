import "server-only";
import { db } from "@/lib/db";
import { addMonths, endOfMonth, startOfMonth, toISODate } from "@/lib/dates";
import { Decimal, sumBy, ZERO } from "@/lib/money";
import { expenseByCategoryMonth, monthlyDebtService, monthlyIncomeExpense } from "@/repositories/ledger-repository";
import { balanceSheet } from "@/services/account-service";
import { listDebts } from "@/services/debt-service";

export interface SimulationBaseline {
  monthlyIncome: string;
  monthlyExpense: string;
  /** Capital pagado a deudas al mes (no es gasto, pero sí sale de la liquidez). */
  monthlyPrincipal: string;
  essentialExpense: string;
  liquidAssets: string;
  investments: string;
  emergencyFund: string;
  debtPayments: string;
  months: number;
  debts: { id: string; name: string; outstanding: string; rate: string; payment: string; frequency: "WEEKLY" | "BIWEEKLY" | "MONTHLY"; remainingPeriods: number; nextPaymentDate: string }[];
}

/** Promedios de los últimos 6 meses cerrados: base común de todos los simuladores. */
export async function simulationBaseline(userId: string, today: Date): Promise<SimulationBaseline> {
  const from = startOfMonth(addMonths(today, -6));
  const to = endOfMonth(addMonths(today, -1));
  const [ie, debtService, byCat, essentials, sheet, debts, emergency] = await Promise.all([
    monthlyIncomeExpense(userId, { from, to }),
    monthlyDebtService(userId, from, to),
    expenseByCategoryMonth(userId, { from, to }),
    db.category.findMany({ where: { userId, isEssential: true }, select: { id: true } }),
    balanceSheet(userId),
    listDebts(userId, today),
    db.goalContribution.aggregate({ where: { userId, goal: { kind: "EMERGENCY_FUND" } }, _sum: { amount: true } }),
  ]);
  const months = Math.max(ie.length, 1);
  const essentialIds = new Set(essentials.map((c) => c.id));
  const interestByMonth = sumBy(debts.flatMap((d) => d.payments.filter((p) => p.date >= from && p.date <= to)), (p) => p.interest);
  const principal = sumBy(debtService.values(), (v) => v).minus(interestByMonth);
  const active = debts.filter((d) => d.status === "ACTIVE" && d.remaining && d.nextPaymentDate);
  return {
    monthlyIncome: sumBy(ie, (m) => m.income.minus(m.extraordinaryIncome)).dividedBy(months).toFixed(2),
    monthlyExpense: sumBy(ie, (m) => m.expense).dividedBy(months).toFixed(2),
    monthlyPrincipal: Decimal.max(principal, ZERO).dividedBy(months).toFixed(2),
    essentialExpense: sumBy(byCat.filter((c) => c.categoryId && essentialIds.has(c.categoryId)), (c) => c.total).dividedBy(months).toFixed(2),
    liquidAssets: sheet.liquidAssets.toFixed(2),
    investments: sheet.investmentAssets.toFixed(2),
    emergencyFund: (emergency._sum.amount ?? ZERO).toFixed(2),
    debtPayments: sumBy(active, (d) => d.paymentAmount).toFixed(2),
    months: ie.length,
    debts: active.map((d) => ({
      id: d.id, name: d.name, outstanding: d.outstanding.toFixed(2), rate: d.annualInterestRate.toFixed(4), payment: d.paymentAmount.toFixed(2),
      frequency: d.frequency, remainingPeriods: d.remaining!.periods, nextPaymentDate: toISODate(d.nextPaymentDate!),
    })),
  };
}
