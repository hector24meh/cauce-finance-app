"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { isValidISODate } from "@/lib/dates";
import { analyzeImport, type AnalyzedRow, commitImport, MAX_IMPORT_ROWS, undoImport } from "@/services/import-service";
import { commitStatement } from "@/services/statement-service";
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

const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/);
const isoDate = z.string().refine(isValidISODate, "Fecha inválida");
const statementCommitSchema = z.object({
  fileHash: z.string().regex(/^[0-9a-f]{64}$/),
  fileName: z.string().trim().min(1).max(255),
  accountId: z.string().cuid(),
  statement: z.object({
    bank: z.string().min(1).max(40),
    kind: z.enum(["CREDIT_CARD", "DEPOSIT"]),
    periodStart: isoDate,
    periodEnd: isoDate,
    dueDate: isoDate.nullable(),
    openingBalance: money,
    closingBalance: money,
    card: z.object({
      creditLimit: money.nullable(), available: money.nullable(), periodBalance: money, noInterestPayment: money, minimumPayment: money,
      pendingInstallments: money, interest: money, fees: money, annualRate: z.string().max(10).nullable(), purchases: money, payments: money,
    }).nullable(),
  }),
  rows: z.array(z.object({
    action: z.enum(["create", "confirm", "skip"]),
    type: z.enum(["EXPENSE", "INCOME", "REFUND", "TRANSFER", "CARD_PAYMENT"]),
    date: isoDate,
    description: z.string().trim().min(1).max(160),
    detail: z.string().max(500).nullable(),
    amount: money.refine((v) => Number(v) > 0),
    direction: z.enum(["debit", "credit"]),
    categoryId: z.string().cuid().nullable(),
    subcategoryId: z.string().cuid().nullable(),
    otherAccountId: z.string().cuid().nullable(),
    installmentMonths: z.number().int().min(2).max(60).nullable(),
    isExtraordinary: z.boolean(),
    matchId: z.string().cuid().nullable(),
  }).superRefine((r, ctx) => {
    if (r.action !== "create") return;
    const transfer = r.type === "TRANSFER" || r.type === "CARD_PAYMENT";
    if (transfer && !r.otherAccountId) ctx.addIssue({ code: "custom", message: `"${r.description}": elige la otra cuenta` });
    if (!transfer && !r.categoryId) ctx.addIssue({ code: "custom", message: `"${r.description}": elige una categoría` });
  })).max(2000),
  cardUpdates: z.array(z.object({ field: z.enum(["statementDay", "paymentDueDays", "creditLimit", "annualInterestRate"]), value: z.string().regex(/^\d{1,12}(\.\d{1,4})?$/) })).max(4),
});

export async function commitStatementAction(input: unknown): Promise<ActionResult<{ batchId: string; created: number; confirmed: number; failures: { description: string; error: string }[] }>> {
  return runAction("import.statement", async () => {
    const user = await requireUser();
    const parsed = statementCommitSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    const r = await commitStatement(user.id, parsed.data);
    revalidatePath("/", "layout");
    return ok(r, `Estado de cuenta importado: ${r.created} movimiento(s) nuevo(s)${r.confirmed ? `, ${r.confirmed} confirmado(s)` : ""}`);
  });
}
