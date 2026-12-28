import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { diffDays, makeDate, monthRange, previousMonth } from "@/lib/dates";
import { budgetLine, projectedSpend } from "@/lib/finance/budget";
import { Decimal, sumBy, toDecimal, ZERO } from "@/lib/money";
import { expenseByCategoryMonth } from "@/repositories/ledger-repository";
import { audit } from "@/services/audit-service";
import type { BudgetInput } from "@/schemas/budget";
import { DomainError } from "@/types/action";

export function budgetRange(b: { period: "MONTHLY" | "ANNUAL"; year: number; month: number }) {
  if (b.period === "MONTHLY") return monthRange(b.year, b.month);
  return { start: makeDate(b.year, 1, 1), end: makeDate(b.year, 12, 31) };
}

export async function listBudgets(userId: string) {
  return db.budget.findMany({
    where: { userId },
    orderBy: [{ year: "desc" }, { month: "desc" }],
    include: { _count: { select: { items: true } } },
  });
}

/** Presupuesto con consumido, restante, % y proyección al cierre por partida. */
export async function getBudgetStatus(userId: string, budgetId: string, today: Date) {
  const budget = await db.budget.findFirst({
    where: { id: budgetId, userId },
    include: { items: { include: { category: { select: { id: true, name: true, color: true, isEssential: true } } } } },
  });
  if (!budget) return null;
  const { start, end } = budgetRange(budget);
  const totals = await expenseByCategoryMonth(userId, { from: start, to: end });
  const spentByCategory = new Map<string, Decimal>();
  for (const t of totals) spentByCategory.set(t.categoryId ?? "none", (spentByCategory.get(t.categoryId ?? "none") ?? ZERO).plus(t.total));

  const totalDays = diffDays(start, end) + 1;
  const elapsed = today < start ? 0 : today > end ? totalDays : diffDays(start, today) + 1;
  const items = budget.items
    .map((i) => {
      const line = budgetLine(i.limit, spentByCategory.get(i.categoryId) ?? ZERO, budget.alertThreshold);
      return { id: i.id, category: i.category, ...line, projected: projectedSpend(line.spent, elapsed, totalDays) };
    })
    .sort((a, b) => b.usedPct.comparedTo(a.usedPct));

  const budgetedIds = new Set(budget.items.map((i) => i.categoryId));
  const unbudgeted = sumBy([...spentByCategory.entries()].filter(([id]) => !budgetedIds.has(id)), ([, v]) => Decimal.max(v, 0));
  const itemsLimit = sumBy(budget.items, (i) => i.limit);
  const totalLimit = budget.totalLimit ? toDecimal(budget.totalLimit) : itemsLimit;
  const totalSpent = sumBy(spentByCategory.values(), (v) => Decimal.max(v, 0));
  const overall = budgetLine(totalLimit, budget.totalLimit ? totalSpent : sumBy(items, (i) => i.spent), budget.alertThreshold);

  return {
    budget,
    start,
    end,
    elapsedDays: elapsed,
    totalDays,
    items,
    unbudgeted,
    itemsLimit,
    overall: { ...overall, projected: projectedSpend(overall.spent, elapsed, totalDays) },
  };
}

/** Presupuesto mensual vigente (para el dashboard y las alertas). */
export async function currentMonthBudgetStatus(userId: string, year: number, month: number, today: Date) {
  const budget = await db.budget.findUnique({ where: { userId_period_year_month: { userId, period: "MONTHLY", year, month } }, select: { id: true } });
  return budget ? getBudgetStatus(userId, budget.id, today) : null;
}

async function assertCategories(userId: string, ids: string[]) {
  if (!ids.length) return;
  const count = await db.category.count({ where: { userId, id: { in: ids }, kind: "EXPENSE" } });
  if (count !== new Set(ids).size) throw new DomainError("Alguna categoría no es válida (sólo categorías de gasto)");
}

export async function createBudget(userId: string, input: BudgetInput) {
  await assertCategories(userId, input.items.map((i) => i.categoryId));
  try {
    const b = await db.budget.create({
      data: {
        userId,
        name: input.name,
        period: input.period,
        year: input.year,
        month: input.month,
        totalLimit: input.totalLimit ? new Prisma.Decimal(input.totalLimit) : null,
        alertThreshold: input.alertThreshold,
        items: { create: input.items.map((i) => ({ userId, categoryId: i.categoryId, limit: new Prisma.Decimal(i.limit) })) },
      },
    });
    await audit({ userId, action: "create", entity: "Budget", entityId: b.id });
    return b;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new DomainError("Ya existe un presupuesto para ese periodo");
    throw e;
  }
}

export async function updateBudget(userId: string, id: string, input: BudgetInput) {
  const current = await db.budget.findFirst({ where: { id, userId } });
  if (!current) throw new DomainError("Presupuesto no encontrado");
  await assertCategories(userId, input.items.map((i) => i.categoryId));
  try {
    await db.$transaction([
      db.budget.update({
        where: { id },
        data: {
          name: input.name,
          period: input.period,
          year: input.year,
          month: input.month,
          totalLimit: input.totalLimit ? new Prisma.Decimal(input.totalLimit) : null,
          alertThreshold: input.alertThreshold,
        },
      }),
      db.budgetItem.deleteMany({ where: { budgetId: id } }),
      db.budgetItem.createMany({ data: input.items.map((i) => ({ userId, budgetId: id, categoryId: i.categoryId, limit: new Prisma.Decimal(i.limit) })) }),
    ]);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new DomainError("Ya existe un presupuesto para ese periodo");
    throw e;
  }
  await audit({ userId, action: "update", entity: "Budget", entityId: id });
}

export async function deleteBudget(userId: string, id: string) {
  const res = await db.budget.deleteMany({ where: { id, userId } });
  if (!res.count) throw new DomainError("Presupuesto no encontrado");
  await audit({ userId, action: "delete", entity: "Budget", entityId: id });
}

/** Copia un presupuesto mensual al mes siguiente (o a un mes indicado) con los mismos límites. */
export async function duplicateBudget(userId: string, sourceId: string, target: { year: number; month: number }) {
  const source = await db.budget.findFirst({ where: { id: sourceId, userId }, include: { items: true } });
  if (!source) throw new DomainError("Presupuesto no encontrado");
  if (source.period !== "MONTHLY") throw new DomainError("Sólo se duplican presupuestos mensuales");
  return createBudget(userId, {
    name: source.name,
    period: "MONTHLY",
    year: target.year,
    month: target.month,
    totalLimit: source.totalLimit?.toFixed(2) ?? null,
    alertThreshold: source.alertThreshold,
    items: source.items.map((i) => ({ categoryId: i.categoryId, limit: i.limit.toFixed(2) })),
  });
}

/** Busca el presupuesto mensual previo más reciente para sugerir duplicarlo. */
export async function previousMonthlyBudget(userId: string, year: number, month: number) {
  const prev = previousMonth(year, month);
  return db.budget.findFirst({
    where: { userId, period: "MONTHLY", OR: [{ year: { lt: prev.year } }, { year: prev.year, month: { lte: prev.month } }] },
    orderBy: [{ year: "desc" }, { month: "desc" }],
    select: { id: true, year: true, month: true, name: true },
  });
}
