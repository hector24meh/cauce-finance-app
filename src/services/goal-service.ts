import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addMonths, diffCalendarMonths, monthKey, monthKeysBetween, parseISODate, startOfMonth, toISODate } from "@/lib/dates";
import { goalProgress } from "@/lib/finance/goals";
import { Decimal, sumBy, toDecimal, ZERO } from "@/lib/money";
import { audit } from "@/services/audit-service";
import { createNotification } from "@/services/notification-service";
import { createTransaction } from "@/services/transaction-service";
import type { ContributionInput, GoalInput } from "@/schemas/goal";
import { DomainError } from "@/types/action";

const AVERAGE_WINDOW_MONTHS = 6;

export async function listGoalsWithProgress(userId: string, today: Date) {
  const goals = await db.savingsGoal.findMany({
    where: { userId },
    include: { account: { select: { id: true, name: true } }, contributions: { orderBy: { date: "asc" }, select: { id: true, date: true, amount: true, transactionId: true, notes: true } } },
    orderBy: [{ status: "asc" }, { priority: "asc" }, { targetDate: "asc" }],
  });
  const windowStart = startOfMonth(addMonths(today, -AVERAGE_WINDOW_MONTHS));
  return goals.map((g) => {
    const accumulated = sumBy(g.contributions, (c) => c.amount);
    const recent = g.contributions.filter((c) => c.date >= windowStart && c.date < startOfMonth(today));
    const monthsObserved = Math.min(AVERAGE_WINDOW_MONTHS, Math.max(diffCalendarMonths(g.startDate, startOfMonth(today)), 0));
    const average = monthsObserved > 0 ? sumBy(recent, (c) => c.amount).dividedBy(monthsObserved) : null;
    const progress = goalProgress(
      { targetAmount: g.targetAmount, accumulated, startDate: g.startDate, targetDate: g.targetDate, monthlyContribution: g.monthlyContribution, averageMonthlyContribution: average },
      today,
    );
    // Serie acumulada por mes para la gráfica de avance.
    const months = monthKeysBetween(g.startDate, today);
    const byMonth = new Map<string, Decimal>();
    for (const c of g.contributions) byMonth.set(monthKey(c.date), (byMonth.get(monthKey(c.date)) ?? ZERO).plus(c.amount));
    let running = ZERO;
    const series = months.map((m) => ((running = running.plus(byMonth.get(m) ?? ZERO)), { month: m, accumulated: running }));
    return { ...g, accumulated, averageMonthly: average, progress, series };
  });
}

export type GoalWithProgress = Awaited<ReturnType<typeof listGoalsWithProgress>>[number];

async function assertAccount(userId: string, accountId: string | null) {
  if (!accountId) return;
  const acc = await db.account.findFirst({ where: { id: accountId, userId } });
  if (!acc) throw new DomainError("Cuenta no encontrada");
  if (acc.type === "CREDIT_CARD") throw new DomainError("Una meta no puede asociarse a una tarjeta de crédito");
}

function goalData(input: GoalInput) {
  return {
    name: input.name,
    kind: input.kind,
    targetAmount: new Prisma.Decimal(input.targetAmount),
    startDate: parseISODate(input.startDate),
    targetDate: parseISODate(input.targetDate),
    priority: input.priority,
    monthlyContribution: new Prisma.Decimal(input.monthlyContribution),
    accountId: input.accountId,
    color: input.color,
    status: input.status,
  };
}

export async function createGoal(userId: string, input: GoalInput) {
  await assertAccount(userId, input.accountId);
  const g = await db.savingsGoal.create({ data: { userId, ...goalData(input) } });
  await audit({ userId, action: "create", entity: "SavingsGoal", entityId: g.id });
  return g;
}

export async function updateGoal(userId: string, id: string, input: GoalInput) {
  await assertAccount(userId, input.accountId);
  const res = await db.savingsGoal.updateMany({ where: { id, userId }, data: goalData(input) });
  if (!res.count) throw new DomainError("Meta no encontrada");
  await audit({ userId, action: "update", entity: "SavingsGoal", entityId: id });
}

/** Al borrar la meta, las aportaciones con transferencia conservan la transacción (se vuelve transferencia simple). */
export async function deleteGoal(userId: string, id: string) {
  const goal = await db.savingsGoal.findFirst({ where: { id, userId }, include: { contributions: { select: { transactionId: true } } } });
  if (!goal) throw new DomainError("Meta no encontrada");
  const txIds = goal.contributions.map((c) => c.transactionId).filter(Boolean) as string[];
  await db.$transaction([
    db.goalContribution.deleteMany({ where: { goalId: id } }),
    db.transaction.updateMany({ where: { userId, id: { in: txIds } }, data: { type: "TRANSFER" } }),
    db.savingsGoal.delete({ where: { id } }),
  ]);
  await audit({ userId, action: "delete", entity: "SavingsGoal", entityId: id });
}

export async function addContribution(userId: string, input: ContributionInput) {
  const goal = await db.savingsGoal.findFirst({ where: { id: input.goalId, userId } });
  if (!goal) throw new DomainError("Meta no encontrada");
  if (input.mode === "transfer") {
    if (!goal.accountId) throw new DomainError("La meta no tiene cuenta asociada; registra la aportación como asignación manual");
    const r = await createTransaction(userId, {
      date: input.date,
      description: `Aportación: ${goal.name}`,
      amount: input.amount,
      type: "GOAL_CONTRIBUTION",
      status: "CLEARED",
      accountId: input.fromAccountId!,
      destinationAccountId: goal.accountId,
      categoryId: null,
      subcategoryId: null,
      paymentMethod: "TRANSFER",
      notes: input.notes,
      isExtraordinary: false,
      goalId: goal.id,
      installmentMonths: null,
      force: true,
    });
    if (r.status !== "created") throw new DomainError("No se pudo registrar la aportación");
  } else {
    const amount = new Prisma.Decimal(input.amount);
    if (input.direction === "withdrawal") {
      const accumulated = sumBy(await db.goalContribution.findMany({ where: { goalId: goal.id }, select: { amount: true } }), (c) => c.amount);
      if (amount.greaterThan(accumulated.toString())) throw new DomainError("El retiro excede el monto acumulado");
    }
    await db.goalContribution.create({
      data: { userId, goalId: goal.id, date: parseISODate(input.date), amount: input.direction === "withdrawal" ? amount.negated() : amount, notes: input.notes },
    });
  }
  await audit({ userId, action: "create", entity: "GoalContribution", metadata: { goalId: goal.id, mode: input.mode } });
  await syncGoalStatus(userId, goal.id);
}

/** Si se alcanzó el objetivo, marca la meta como lograda y genera el aviso una sola vez. */
export async function syncGoalStatus(userId: string, goalId: string) {
  const goal = await db.savingsGoal.findFirst({ where: { id: goalId, userId }, include: { contributions: { select: { amount: true } } } });
  if (!goal) return;
  const accumulated = sumBy(goal.contributions, (c) => c.amount);
  const reached = accumulated.gte(toDecimal(goal.targetAmount));
  if (reached && goal.status === "ACTIVE") {
    await db.savingsGoal.update({ where: { id: goalId }, data: { status: "ACHIEVED" } });
    await createNotification(userId, {
      type: "GOAL_ACHIEVED",
      severity: "INFO",
      title: `Meta alcanzada: ${goal.name}`,
      body: "Llegaste a tu monto objetivo. Considera redirigir la aportación mensual a tu siguiente meta.",
      href: "/metas",
      dedupeKey: `goal-achieved:${goal.id}`,
    });
  } else if (!reached && goal.status === "ACHIEVED") {
    await db.savingsGoal.update({ where: { id: goalId }, data: { status: "ACTIVE" } });
  }
}

export async function deleteContribution(userId: string, contributionId: string) {
  const c = await db.goalContribution.findFirst({ where: { id: contributionId, userId } });
  if (!c) throw new DomainError("Aportación no encontrada");
  if (c.transactionId) await db.transaction.delete({ where: { id: c.transactionId } });
  else await db.goalContribution.delete({ where: { id: c.id } });
  await audit({ userId, action: "delete", entity: "GoalContribution", entityId: c.id });
  await syncGoalStatus(userId, c.goalId);
}

export function goalDates(g: { startDate: Date; targetDate: Date }) {
  return { startDate: toISODate(g.startDate), targetDate: toISODate(g.targetDate) };
}
