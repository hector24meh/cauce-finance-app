import "server-only";
import { Prisma, type TransactionType } from "@prisma/client";
import { db, type TxClient } from "@/lib/db";
import { addDays, parseISODate, toISODate } from "@/lib/dates";
import { firstInstallmentDueDate } from "@/lib/finance/credit-card";
import { fingerprint, isLikelyDuplicate } from "@/lib/finance/duplicates";
import { categoryKindFor, requiresCategory, requiresDestination } from "@/lib/finance/ledger";
import { audit } from "@/services/audit-service";
import type { TransactionInput, TransactionQuery } from "@/schemas/transaction";
import { DomainError } from "@/types/action";

export interface DuplicateMatch {
  id: string;
  date: string;
  description: string;
  amount: string;
}

/** Valida reglas de negocio y pertenencia al usuario. Devuelve datos normalizados. */
async function validate(userId: string, input: TransactionInput, client: TxClient | typeof db = db) {
  if (input.type === "DEBT_PAYMENT") {
    throw new DomainError("Los abonos a deudas se registran desde el módulo de Deudas (separa capital e intereses).");
  }
  const accountIds = [input.accountId, input.destinationAccountId].filter(Boolean) as string[];
  const accounts = await client.account.findMany({
    where: { userId, id: { in: accountIds } },
    select: { id: true, type: true, status: true, name: true },
  });
  const origin = accounts.find((a) => a.id === input.accountId);
  if (!origin) throw new DomainError("Cuenta de origen no encontrada");
  if (origin.status === "ARCHIVED") throw new DomainError(`La cuenta "${origin.name}" está archivada`);

  let destinationAccountId: string | null = null;
  if (requiresDestination(input.type)) {
    const destination = accounts.find((a) => a.id === input.destinationAccountId);
    if (!destination) throw new DomainError("Selecciona la cuenta de destino");
    if (destination.id === origin.id) throw new DomainError("Origen y destino deben ser distintos");
    if (destination.status === "ARCHIVED") throw new DomainError(`La cuenta "${destination.name}" está archivada`);
    if (input.type === "CARD_PAYMENT" && destination.type !== "CREDIT_CARD") {
      throw new DomainError("El destino de un pago de tarjeta debe ser una tarjeta de crédito");
    }
    if (input.type === "CARD_PAYMENT" && origin.type === "CREDIT_CARD") {
      throw new DomainError("No se puede pagar una tarjeta con otra tarjeta");
    }
    if (input.type === "TRANSFER" && destination.type === "CREDIT_CARD") {
      throw new DomainError('Para abonar a una tarjeta usa el tipo "Pago de tarjeta"');
    }
    destinationAccountId = destination.id;
  }

  let categoryId: string | null = null;
  let subcategoryId: string | null = null;
  if (requiresCategory(input.type)) {
    if (!input.categoryId) throw new DomainError("Selecciona una categoría");
    const category = await client.category.findFirst({ where: { id: input.categoryId, userId }, select: { id: true, kind: true } });
    if (!category) throw new DomainError("Categoría no encontrada");
    if (category.kind !== categoryKindFor(input.type)) {
      throw new DomainError(input.type === "INCOME" ? "Usa una categoría de ingreso" : "Usa una categoría de gasto");
    }
    categoryId = category.id;
    if (input.subcategoryId) {
      const sub = await client.subcategory.findFirst({ where: { id: input.subcategoryId, userId, categoryId }, select: { id: true } });
      if (!sub) throw new DomainError("La subcategoría no pertenece a la categoría");
      subcategoryId = sub.id;
    }
  }

  let goal: { id: string; accountId: string | null } | null = null;
  if (input.type === "GOAL_CONTRIBUTION") {
    if (!input.goalId) throw new DomainError("Selecciona la meta");
    goal = await client.savingsGoal.findFirst({ where: { id: input.goalId, userId }, select: { id: true, accountId: true } });
    if (!goal) throw new DomainError("Meta no encontrada");
    if (goal.accountId && goal.accountId !== destinationAccountId) {
      throw new DomainError("El destino debe ser la cuenta asociada a la meta");
    }
  }

  let installment: { creditCardId: string; months: number; firstDueDate: Date } | null = null;
  if (input.installmentMonths && input.installmentMonths >= 2) {
    if (input.type !== "EXPENSE" || origin.type !== "CREDIT_CARD") {
      throw new DomainError("Los meses sin intereses sólo aplican a compras con tarjeta de crédito");
    }
    const card = await client.creditCard.findUnique({ where: { accountId: origin.id } });
    if (!card) throw new DomainError("La tarjeta no tiene datos de crédito configurados");
    installment = {
      creditCardId: card.id,
      months: input.installmentMonths,
      firstDueDate: firstInstallmentDueDate(parseISODate(input.date), card.statementDay, card.paymentDueDays),
    };
  }

  return {
    data: {
      date: parseISODate(input.date),
      description: input.description,
      amount: new Prisma.Decimal(input.amount),
      type: input.type as TransactionType,
      status: input.status,
      accountId: origin.id,
      destinationAccountId,
      categoryId,
      subcategoryId,
      paymentMethod: input.type === "EXPENSE" && origin.type === "CREDIT_CARD" ? "CREDIT_CARD" : input.paymentMethod,
      notes: input.notes,
      isExtraordinary: input.type === "INCOME" ? input.isExtraordinary : false,
      fingerprint: fingerprint(input.date, input.amount, input.description),
    },
    goal,
    installment,
  };
}

/** Posibles duplicados de un movimiento (misma cuenta, mismo monto, ±3 días, descripción similar). */
export async function findPossibleDuplicates(
  userId: string,
  candidate: { date: Date; amount: Prisma.Decimal | string; accountId: string; description: string },
  excludeId?: string,
): Promise<DuplicateMatch[]> {
  const nearby = await db.transaction.findMany({
    where: {
      userId,
      accountId: candidate.accountId,
      amount: new Prisma.Decimal(candidate.amount.toString()),
      status: { not: "VOID" },
      date: { gte: addDays(candidate.date, -3), lte: addDays(candidate.date, 3) },
      ...(excludeId ? { NOT: { id: excludeId } } : {}),
    },
    select: { id: true, date: true, description: true, amount: true, accountId: true },
    take: 20,
  });
  return nearby
    .filter((t) => isLikelyDuplicate({ ...t, amount: t.amount.toString() }, { ...candidate, amount: candidate.amount.toString() }))
    .map((t) => ({ id: t.id, date: toISODate(t.date), description: t.description, amount: t.amount.toFixed(2) }));
}

export type CreateResult = { status: "created"; id: string } | { status: "duplicate"; matches: DuplicateMatch[] };

export async function createTransaction(
  userId: string,
  input: TransactionInput,
  links: { recurringTransactionId?: string; importBatchId?: string } = {},
): Promise<CreateResult> {
  const { data, goal, installment } = await validate(userId, input);
  if (!input.force) {
    const matches = await findPossibleDuplicates(userId, data);
    if (matches.length) return { status: "duplicate", matches };
  }
  const created = await db.$transaction(async (tx) => {
    const t = await tx.transaction.create({ data: { ...data, userId, ...links } });
    if (goal) {
      await tx.goalContribution.create({ data: { userId, goalId: goal.id, date: data.date, amount: data.amount, transactionId: t.id } });
    }
    if (installment) {
      await tx.installment.create({ data: { userId, transactionId: t.id, ...installment } });
    }
    return t;
  });
  await audit({ userId, action: "create", entity: "Transaction", entityId: created.id, metadata: { type: data.type } });
  return { status: "created", id: created.id };
}

export async function updateTransaction(userId: string, id: string, input: TransactionInput): Promise<void> {
  const current = await db.transaction.findFirst({
    where: { id, userId },
    select: { id: true, debtPaymentId: true, goalContribution: { select: { id: true } }, installment: { select: { id: true } } },
  });
  if (!current) throw new DomainError("Movimiento no encontrado");
  if (current.debtPaymentId) throw new DomainError("Este movimiento pertenece a un abono de deuda; edítalo desde Deudas.");
  const { data, goal, installment } = await validate(userId, input);
  await db.$transaction(async (tx) => {
    await tx.transaction.update({ where: { id }, data });
    if (goal) {
      await tx.goalContribution.upsert({
        where: { transactionId: id },
        create: { userId, goalId: goal.id, date: data.date, amount: data.amount, transactionId: id },
        update: { goalId: goal.id, date: data.date, amount: data.amount },
      });
    } else if (current.goalContribution) {
      await tx.goalContribution.delete({ where: { transactionId: id } });
    }
    if (installment) {
      await tx.installment.upsert({
        where: { transactionId: id },
        create: { userId, transactionId: id, ...installment },
        update: installment,
      });
    } else if (current.installment) {
      await tx.installment.delete({ where: { transactionId: id } });
    }
  });
  await audit({ userId, action: "update", entity: "Transaction", entityId: id });
}

export async function deleteTransactions(userId: string, ids: string[]): Promise<number> {
  const linked = await db.transaction.count({ where: { userId, id: { in: ids }, debtPaymentId: { not: null } } });
  if (linked > 0) throw new DomainError("Algunos movimientos pertenecen a abonos de deuda; elimínalos desde Deudas.");
  const res = await db.transaction.deleteMany({ where: { userId, id: { in: ids } } });
  await audit({ userId, action: "delete", entity: "Transaction", metadata: { count: res.count } });
  return res.count;
}

export async function setTransactionsStatus(userId: string, ids: string[], status: "PENDING" | "CLEARED" | "VOID") {
  const res = await db.transaction.updateMany({ where: { userId, id: { in: ids } }, data: { status } });
  await audit({ userId, action: "update", entity: "Transaction", metadata: { count: res.count, status } });
  return res.count;
}

/** Recategoriza en lote; sólo aplica a movimientos cuyo tipo es compatible con la categoría. */
export async function categorizeTransactions(userId: string, ids: string[], categoryId: string) {
  const category = await db.category.findFirst({ where: { id: categoryId, userId } });
  if (!category) throw new DomainError("Categoría no encontrada");
  const types: TransactionType[] = category.kind === "INCOME" ? ["INCOME"] : ["EXPENSE", "REFUND"];
  const res = await db.transaction.updateMany({
    where: { userId, id: { in: ids }, type: { in: types } },
    data: { categoryId, subcategoryId: null },
  });
  await audit({ userId, action: "update", entity: "Transaction", metadata: { count: res.count, categoryId } });
  return { updated: res.count, skipped: ids.length - res.count };
}

export function buildTransactionWhere(userId: string, q: Partial<TransactionQuery>): Prisma.TransactionWhereInput {
  const where: Prisma.TransactionWhereInput = { userId };
  if (q.q) {
    where.OR = [
      { description: { contains: q.q, mode: "insensitive" } },
      { notes: { contains: q.q, mode: "insensitive" } },
    ];
  }
  if (q.type) where.type = q.type;
  if (q.status) where.status = q.status;
  if (q.accountId) {
    where.AND = [{ OR: [{ accountId: q.accountId }, { destinationAccountId: q.accountId }] }];
  }
  if (q.categoryId) where.categoryId = q.categoryId;
  if (q.from || q.to) {
    where.date = { ...(q.from ? { gte: parseISODate(q.from) } : {}), ...(q.to ? { lte: parseISODate(q.to) } : {}) };
  }
  if (q.min || q.max) {
    where.amount = {
      ...(q.min ? { gte: new Prisma.Decimal(q.min) } : {}),
      ...(q.max ? { lte: new Prisma.Decimal(q.max) } : {}),
    };
  }
  return where;
}

export const transactionListSelect = {
  id: true,
  date: true,
  description: true,
  amount: true,
  type: true,
  status: true,
  paymentMethod: true,
  notes: true,
  isExtraordinary: true,
  accountId: true,
  destinationAccountId: true,
  categoryId: true,
  subcategoryId: true,
  debtPaymentId: true,
  recurringTransactionId: true,
  createdAt: true,
  updatedAt: true,
  account: { select: { name: true, color: true, type: true } },
  destinationAccount: { select: { name: true, color: true } },
  category: { select: { name: true, color: true } },
  subcategory: { select: { name: true } },
  goalContribution: { select: { goalId: true } },
  installment: { select: { months: true } },
} satisfies Prisma.TransactionSelect;

export async function listTransactions(userId: string, q: TransactionQuery) {
  const where = buildTransactionWhere(userId, q);
  const orderBy: Prisma.TransactionOrderByWithRelationInput[] = [{ [q.sort]: q.dir }, { createdAt: "desc" }, { id: "desc" }];
  const [total, rows, sums] = await Promise.all([
    db.transaction.count({ where }),
    db.transaction.findMany({ where, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize, select: transactionListSelect }),
    db.transaction.groupBy({ by: ["type"], where: { ...where, status: "CLEARED" }, _sum: { amount: true } }),
  ]);
  const byType = Object.fromEntries(sums.map((s) => [s.type, s._sum.amount ?? new Prisma.Decimal(0)]));
  return { total, rows, byType, pageCount: Math.max(Math.ceil(total / q.pageSize), 1) };
}
