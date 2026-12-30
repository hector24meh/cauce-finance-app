import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { addDays, parseISODate, toISODate } from "@/lib/dates";
import { occurrencesBetween, OCCURRENCES_PER_MONTH } from "@/lib/finance/recurrence";
import { logger } from "@/lib/logger";
import { Decimal, toDecimal, ZERO } from "@/lib/money";
import { audit } from "@/services/audit-service";
import { createTransaction } from "@/services/transaction-service";
import type { RecurringData as RecurringInput } from "@/schemas/recurring";
import { DomainError } from "@/types/action";

export async function listRecurring(userId: string) {
  return db.recurringTransaction.findMany({
    where: { userId },
    include: {
      account: { select: { name: true, color: true } },
      destinationAccount: { select: { name: true } },
      category: { select: { name: true, color: true } },
      _count: { select: { transactions: true } },
    },
    orderBy: [{ isActive: "desc" }, { type: "asc" }, { description: "asc" }],
  });
}

/** Equivalente mensual de una regla (p. ej. quincenal × 2). */
export function monthlyEquivalent(r: { amount: Prisma.Decimal | Decimal; frequency: keyof typeof OCCURRENCES_PER_MONTH }) {
  return toDecimal(r.amount).times(OCCURRENCES_PER_MONTH[r.frequency]);
}

async function validateRule(userId: string, input: RecurringInput) {
  // Reutiliza la validación del motor de transacciones con un movimiento de prueba (sin guardarlo).
  const accounts = await db.account.findMany({ where: { userId, id: { in: [input.accountId, input.destinationAccountId].filter(Boolean) as string[] } } });
  if (!accounts.find((a) => a.id === input.accountId)) throw new DomainError("Cuenta no encontrada");
  if ((input.type === "TRANSFER" || input.type === "CARD_PAYMENT") && !accounts.find((a) => a.id === input.destinationAccountId)) {
    throw new DomainError("Selecciona la cuenta de destino");
  }
  if (input.type === "CARD_PAYMENT" && accounts.find((a) => a.id === input.destinationAccountId)?.type !== "CREDIT_CARD") {
    throw new DomainError("El destino debe ser una tarjeta de crédito");
  }
  if (input.type === "INCOME" || input.type === "EXPENSE") {
    if (!input.categoryId) throw new DomainError("Selecciona una categoría");
    const cat = await db.category.findFirst({ where: { id: input.categoryId, userId, kind: input.type } });
    if (!cat) throw new DomainError("Categoría no válida para el tipo");
  }
}

function ruleData(input: RecurringInput) {
  const isTransfer = input.type === "TRANSFER" || input.type === "CARD_PAYMENT";
  return {
    description: input.description,
    amount: new Prisma.Decimal(input.amount),
    type: input.type,
    categoryId: isTransfer ? null : input.categoryId,
    subcategoryId: isTransfer ? null : input.subcategoryId,
    accountId: input.accountId,
    destinationAccountId: isTransfer ? input.destinationAccountId : null,
    paymentMethod: input.paymentMethod,
    frequency: input.frequency,
    startDate: parseISODate(input.startDate),
    endDate: input.endDate ? parseISODate(input.endDate) : null,
    autoCreate: input.autoCreate,
    isActive: input.isActive,
    notes: input.notes ?? null,
    reminderDaysBefore: input.reminderDaysBefore ?? null,
    isVariable: input.type === "INCOME" ? (input.isVariable ?? false) : false,
    incomeKind: input.type === "INCOME" ? (input.incomeKind ?? null) : null,
    monthDays:
      input.frequency === "SEMIMONTHLY" ? [...(input.monthDays ?? [])].sort((a, b) => a - b)
      : ["MONTHLY", "BIMONTHLY", "QUARTERLY", "ANNUAL"].includes(input.frequency) ? (input.monthDays ?? []).slice(0, 1)
      : [],
  };
}

export async function createRecurring(userId: string, input: RecurringInput) {
  await validateRule(userId, input);
  const r = await db.recurringTransaction.create({ data: { userId, ...ruleData(input) } });
  await audit({ userId, action: "create", entity: "RecurringTransaction", entityId: r.id });
  return r;
}

export async function updateRecurring(userId: string, id: string, input: RecurringInput) {
  await validateRule(userId, input);
  const res = await db.recurringTransaction.updateMany({ where: { id, userId }, data: ruleData(input) });
  if (!res.count) throw new DomainError("Regla no encontrada");
  await audit({ userId, action: "update", entity: "RecurringTransaction", entityId: id });
}

/** Los movimientos ya generados se conservan (pierden el vínculo a la regla). */
export async function deleteRecurring(userId: string, id: string) {
  const res = await db.recurringTransaction.deleteMany({ where: { id, userId } });
  if (!res.count) throw new DomainError("Regla no encontrada");
  await audit({ userId, action: "delete", entity: "RecurringTransaction", entityId: id });
}

/**
 * Genera como PENDIENTES los movimientos vencidos de reglas con generación automática.
 * Idempotente: la restricción única (regla, fecha) impide duplicados aunque se ejecute en paralelo.
 */
export async function materializeRecurring(userId: string, today: Date): Promise<number> {
  const rules = await db.recurringTransaction.findMany({ where: { userId, isActive: true, autoCreate: true, startDate: { lte: today } } });
  let created = 0;
  for (const rule of rules) {
    const from = rule.lastGeneratedOn ? addDays(rule.lastGeneratedOn, 1) : rule.startDate;
    const dates = occurrencesBetween(rule, from, today);
    for (const date of dates) {
      try {
        const r = await createTransaction(
          userId,
          {
            date: toISODate(date),
            description: rule.description,
            amount: rule.amount.toFixed(2),
            type: rule.type,
            status: "PENDING",
            accountId: rule.accountId,
            destinationAccountId: rule.destinationAccountId,
            categoryId: rule.categoryId,
            subcategoryId: rule.subcategoryId,
            paymentMethod: rule.paymentMethod,
            notes: null,
            isExtraordinary: false,
            goalId: null,
            installmentMonths: null,
            force: true,
          },
          { recurringTransactionId: rule.id },
        );
        if (r.status === "created") created++;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
        logger.warn("recurring.materialize_skipped", { ruleId: rule.id, error });
        break;
      }
    }
    if (dates.length) await db.recurringTransaction.update({ where: { id: rule.id }, data: { lastGeneratedOn: dates[dates.length - 1] } });
  }
  return created;
}

export interface UpcomingOccurrence {
  ruleId: string;
  date: Date;
  description: string;
  amount: Decimal;
  type: string;
  accountId: string;
  destinationAccountId: string | null;
  categoryId: string | null;
  reminderDaysBefore: number | null;
  isVariable: boolean;
}

/** Próximas ocurrencias (aún no materializadas) dentro de [from, to]. */
export async function upcomingRecurring(userId: string, from: Date, to: Date): Promise<UpcomingOccurrence[]> {
  const rules = await db.recurringTransaction.findMany({ where: { userId, isActive: true } });
  const out: UpcomingOccurrence[] = [];
  for (const r of rules) {
    const start = r.lastGeneratedOn && r.lastGeneratedOn >= from ? addDays(r.lastGeneratedOn, 1) : from;
    for (const date of occurrencesBetween(r, start, to)) {
      out.push({ ruleId: r.id, date, description: r.description, amount: toDecimal(r.amount), type: r.type, accountId: r.accountId, destinationAccountId: r.destinationAccountId, categoryId: r.categoryId, reminderDaysBefore: r.reminderDaysBefore, isVariable: r.isVariable });
    }
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime());
}

/** Ingreso y gasto recurrentes mensuales equivalentes (base de proyecciones). */
export async function recurringMonthlyTotals(userId: string) {
  const rules = await db.recurringTransaction.findMany({ where: { userId, isActive: true, type: { in: ["INCOME", "EXPENSE"] } } });
  let income = ZERO;
  let expense = ZERO;
  for (const r of rules) {
    const m = monthlyEquivalent(r);
    if (r.type === "INCOME") income = income.plus(m);
    else expense = expense.plus(m);
  }
  return { income, expense };
}
