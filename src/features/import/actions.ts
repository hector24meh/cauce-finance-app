"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { isValidISODate } from "@/lib/dates";
import { analyzeImport, type AnalyzedRow, commitImport, MAX_IMPORT_ROWS, undoImport } from "@/services/import-service";
import { runAction } from "@/features/shared";
import { type ActionResult, fromZodError, ok } from "@/types/action";

const col = z.number().int().min(0).max(29);
const mappingSchema = z.object({
  date: col,
  description: col,
  amountMode: z.enum(["signed", "split"]),
  amount: col.optional(),
  debit: col.optional(),
  credit: col.optional(),
  category: col.nullable().optional(),
  notes: col.nullable().optional(),
  dateFormat: z.enum(["auto", "DMY", "MDY", "YMD"]),
  sign: z.enum(["negative_is_expense", "positive_is_expense"]),
}).refine((m) => (m.amountMode === "signed" ? m.amount !== undefined : m.debit !== undefined && m.credit !== undefined), "Selecciona las columnas de monto");

const rowsSchema = z.array(z.array(z.string().max(500)).max(30)).min(1).max(MAX_IMPORT_ROWS);

export async function analyzeImportAction(input: unknown): Promise<ActionResult<AnalyzedRow[]>> {
  return runAction("import.analyze", async () => {
    const user = await requireUser();
    const parsed = z.object({ accountId: z.string().cuid(), mapping: mappingSchema, rows: rowsSchema }).safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    return ok(await analyzeImport(user.id, parsed.data.accountId, parsed.data.mapping, parsed.data.rows));
  });
}

const commitSchema = z.object({
  accountId: z.string().cuid(),
  fileName: z.string().trim().min(1).max(255),
  totalRows: z.number().int().min(1).max(MAX_IMPORT_ROWS),
  rows: z.array(z.object({
    date: z.string().refine(isValidISODate),
    description: z.string().trim().min(2).max(200),
    amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).refine((v) => Number(v) > 0),
    type: z.enum(["EXPENSE", "INCOME", "REFUND"]),
    categoryId: z.string().cuid(),
    notes: z.string().max(1000).nullable(),
  })).min(1).max(MAX_IMPORT_ROWS),
});

export async function commitImportAction(input: unknown): Promise<ActionResult<{ batchId: string; imported: number; skipped: number; failures: { row: number; error: string }[] }>> {
  return runAction("import.commit", async () => {
    const user = await requireUser();
    const parsed = commitSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    const r = await commitImport(user.id, parsed.data.accountId, parsed.data.fileName, parsed.data.rows, parsed.data.totalRows);
    revalidatePath("/", "layout");
    return ok(r, `${r.imported} movimiento(s) importado(s)`);
  });
}

export async function undoImportAction(batchId: string): Promise<ActionResult> {
  return runAction("import.undo", async () => {
    const user = await requireUser();
    const removed = await undoImport(user.id, z.string().cuid().parse(batchId));
    revalidatePath("/", "layout");
    return ok(undefined, `Importación revertida: ${removed} movimiento(s) eliminado(s)`);
  });
}
