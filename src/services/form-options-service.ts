import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { TransactionFormOptions, TransactionTemplate } from "@/components/transactions/transaction-form-dialog";

/**
 * Movimientos frecuentes de los últimos 180 días (por descripción), con la cuenta, categoría y monto
 * de la vez más reciente. Alimentan el autocompletado y los accesos rápidos del formulario.
 */
async function frequentTemplates(userId: string): Promise<TransactionTemplate[]> {
  const rows = await db.$queryRaw<{ description: string; type: "EXPENSE" | "INCOME"; category_id: string | null; subcategory_id: string | null; account_id: string; payment_method: string; amount: Prisma.Decimal; uses: bigint }[]>`
    SELECT DISTINCT ON (lower(t."description"))
           t."description", t."type", t."categoryId" AS category_id, t."subcategoryId" AS subcategory_id,
           t."accountId" AS account_id, t."paymentMethod" AS payment_method, t."amount",
           COUNT(*) OVER (PARTITION BY lower(t."description")) AS uses
      FROM "Transaction" t
     WHERE t."userId" = ${userId} AND t."type" IN ('EXPENSE','INCOME') AND t."status" <> 'VOID'
       AND t."date" >= CURRENT_DATE - 180
       AND NOT EXISTS (SELECT 1 FROM "Installment" i WHERE i."transactionId" = t."id")
     ORDER BY lower(t."description"), t."date" DESC, t."createdAt" DESC`;
  return rows
    .sort((a, b) => Number(b.uses) - Number(a.uses))
    .slice(0, 40)
    .map((r) => ({
      description: r.description,
      type: r.type,
      categoryId: r.category_id,
      subcategoryId: r.subcategory_id,
      accountId: r.account_id,
      paymentMethod: r.payment_method as TransactionTemplate["paymentMethod"],
      amount: r.amount.toFixed(2),
      uses: Number(r.uses),
    }));
}

/** Catálogos que necesitan los formularios de movimientos (sólo datos del usuario). */
export async function getTransactionFormOptions(userId: string): Promise<TransactionFormOptions> {
  const [accounts, categories, goals, templates] = await Promise.all([
    db.account.findMany({ where: { userId }, select: { id: true, name: true, type: true, color: true, status: true }, orderBy: { name: "asc" } }),
    db.category.findMany({
      where: { userId, archived: false },
      select: { id: true, name: true, kind: true, color: true, subcategories: { where: { archived: false }, select: { id: true, name: true }, orderBy: { name: "asc" } } },
      orderBy: { name: "asc" },
    }),
    db.savingsGoal.findMany({ where: { userId, status: { not: "ACHIEVED" } }, select: { id: true, name: true, accountId: true }, orderBy: { name: "asc" } }),
    frequentTemplates(userId),
  ]);
  return { accounts, categories, goals, templates };
}
