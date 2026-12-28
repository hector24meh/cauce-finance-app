"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { bulkActionSchema, transactionSchema } from "@/schemas/transaction";
import {
  categorizeTransactions,
  createTransaction,
  deleteTransactions,
  type DuplicateMatch,
  setTransactionsStatus,
  updateTransaction,
} from "@/services/transaction-service";
import { runAction } from "@/features/shared";
import { type ActionResult, fromZodError, ok } from "@/types/action";

function refresh() {
  revalidatePath("/", "layout");
}

export type SaveTransactionResult = { saved: true } | { saved: false; duplicates: DuplicateMatch[] };

export async function saveTransactionAction(id: string | null, input: unknown): Promise<ActionResult<SaveTransactionResult>> {
  return runAction<SaveTransactionResult>("transaction.save", async () => {
    const user = await requireUser();
    const parsed = transactionSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    if (id) {
      await updateTransaction(user.id, z.string().cuid().parse(id), parsed.data);
      refresh();
      return ok({ saved: true as const }, "Movimiento actualizado");
    }
    const result = await createTransaction(user.id, parsed.data);
    if (result.status === "duplicate") return ok({ saved: false as const, duplicates: result.matches });
    refresh();
    return ok({ saved: true as const }, "Movimiento registrado");
  });
}

export async function bulkTransactionAction(input: unknown): Promise<ActionResult<{ count: number }>> {
  return runAction("transaction.bulk", async () => {
    const user = await requireUser();
    const parsed = bulkActionSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    const p = parsed.data;
    let count = 0;
    let message = "";
    if (p.action === "delete") {
      count = await deleteTransactions(user.id, p.ids);
      message = `${count} movimiento(s) eliminado(s)`;
    } else if (p.action === "status") {
      count = await setTransactionsStatus(user.id, p.ids, p.status);
      message = `${count} movimiento(s) actualizado(s)`;
    } else {
      const r = await categorizeTransactions(user.id, p.ids, p.categoryId);
      count = r.updated;
      message = r.skipped
        ? `${r.updated} recategorizado(s); ${r.skipped} omitido(s) por tipo incompatible`
        : `${r.updated} recategorizado(s)`;
    }
    refresh();
    return ok({ count }, message);
  });
}
