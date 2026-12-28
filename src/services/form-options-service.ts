import "server-only";
import { db } from "@/lib/db";
import type { TransactionFormOptions } from "@/components/transactions/transaction-form-dialog";

/** Catálogos que necesitan los formularios de movimientos (sólo datos del usuario). */
export async function getTransactionFormOptions(userId: string): Promise<TransactionFormOptions> {
  const [accounts, categories, goals] = await Promise.all([
    db.account.findMany({ where: { userId }, select: { id: true, name: true, type: true, color: true, status: true }, orderBy: { name: "asc" } }),
    db.category.findMany({
      where: { userId, archived: false },
      select: { id: true, name: true, kind: true, color: true, subcategories: { where: { archived: false }, select: { id: true, name: true }, orderBy: { name: "asc" } } },
      orderBy: { name: "asc" },
    }),
    db.savingsGoal.findMany({ where: { userId, status: { not: "ACHIEVED" } }, select: { id: true, name: true, accountId: true }, orderBy: { name: "asc" } }),
  ]);
  return { accounts, categories, goals };
}
