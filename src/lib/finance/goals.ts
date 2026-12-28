import { addMonths, diffCalendarMonths, diffDays } from "@/lib/dates";
import { Decimal, type MoneyInput, percentOf, roundMoney, toDecimal, ZERO } from "@/lib/money";

export interface GoalInput {
  targetAmount: MoneyInput;
  accumulated: MoneyInput;
  startDate: Date;
  targetDate: Date;
  monthlyContribution: MoneyInput;
  /** Promedio real de aportación mensual (últimos meses). Null si no hay historial. */
  averageMonthlyContribution?: MoneyInput | null;
}

export interface GoalProgress {
  remaining: Decimal;
  progressPct: Decimal;
  monthsRemaining: number;
  /** Aportación mensual necesaria para llegar en la fecha objetivo. */
  requiredMonthly: Decimal;
  /** Fecha estimada al ritmo real (o planeado si no hay historial). Null si el ritmo es 0. */
  estimatedCompletion: Date | null;
  /** Monto que debería llevarse acumulado hoy según un plan lineal. */
  expectedToDate: Decimal;
  /** accumulated − expectedToDate (positivo = adelantado). */
  deviation: Decimal;
  status: "achieved" | "on_track" | "behind" | "overdue";
}

export function goalProgress(goal: GoalInput, today: Date): GoalProgress {
  const target = roundMoney(goal.targetAmount);
  const accumulated = roundMoney(goal.accumulated);
  const remaining = Decimal.max(target.minus(accumulated), ZERO);
  const progressPct = Decimal.min(percentOf(accumulated, target) ?? ZERO, 100);
  const monthsRemaining = Math.max(diffCalendarMonths(today, goal.targetDate), 0);
  const requiredMonthly = remaining.isZero()
    ? ZERO
    : roundMoney(remaining.dividedBy(Math.max(monthsRemaining, 1)));

  const pace = toDecimal(goal.averageMonthlyContribution ?? goal.monthlyContribution);
  let estimatedCompletion: Date | null = null;
  if (remaining.isZero()) estimatedCompletion = today;
  else if (pace.greaterThan(0)) {
    const months = remaining.dividedBy(pace).ceil().toNumber();
    estimatedCompletion = addMonths(today, months);
  }

  const totalDays = Math.max(diffDays(goal.startDate, goal.targetDate), 1);
  const elapsed = Math.min(Math.max(diffDays(goal.startDate, today), 0), totalDays);
  const expectedToDate = roundMoney(target.times(elapsed).dividedBy(totalDays));
  const deviation = accumulated.minus(expectedToDate);

  let status: GoalProgress["status"];
  if (remaining.isZero()) status = "achieved";
  else if (today.getTime() > goal.targetDate.getTime()) status = "overdue";
  else if (deviation.gte(0) || (estimatedCompletion && estimatedCompletion <= goal.targetDate)) status = "on_track";
  else status = "behind";

  return { remaining, progressPct, monthsRemaining, requiredMonthly, estimatedCompletion, expectedToDate, deviation, status };
}
