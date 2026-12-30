import "server-only";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { db } from "@/lib/db";
import { addDays, parseISODate } from "@/lib/dates";
import { merchantKey } from "@/lib/finance/analytics";
import { isLikelyDuplicate } from "@/lib/finance/duplicates";
import { type ColumnMapping, normalizeRow, suggestCategory } from "@/lib/import";
import { audit } from "@/services/audit-service";
import { refreshComputedStatements } from "@/services/credit-card-service";
import { createTransaction } from "@/services/transaction-service";
import { DomainError } from "@/types/action";

export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

/** Lee CSV o XLSX a una matriz de textos. No evalúa fórmulas ni macros: sólo valores. */
export async function parseSpreadsheet(fileName: string, bytes: ArrayBuffer): Promise<{ headers: string[]; rows: string[][] }> {
  const lower = fileName.toLowerCase();
  let matrix: string[][];
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    const text = new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
    matrix = parsed.data.map((r) => r.map((c) => String(c ?? "")));
  } else if (lower.endsWith(".xlsx")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes);
    const ws = wb.worksheets[0];
    if (!ws) throw new DomainError("El archivo no tiene hojas");
    matrix = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values: string[] = [];
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        const v = cell.value;
        let text: string;
        if (v instanceof Date) text = v.toISOString().slice(0, 10);
        else if (v && typeof v === "object" && "result" in v) text = String((v as { result: unknown }).result ?? "");
        else if (v && typeof v === "object" && "text" in v) text = String((v as { text: unknown }).text ?? "");
        else text = v === null || v === undefined ? "" : String(v);
        values[col - 1] = text;
      });
      matrix.push(Array.from(values, (x) => x ?? ""));
    });
  } else {
    throw new DomainError("Formato no soportado. Usa CSV o Excel (.xlsx).");
  }
  matrix = matrix.filter((r) => r.some((c) => c.trim() !== ""));
  if (matrix.length < 2) throw new DomainError("El archivo no tiene filas de datos");
  if (matrix.length - 1 > MAX_IMPORT_ROWS) throw new DomainError(`Máximo ${MAX_IMPORT_ROWS} filas por importación`);
  const width = Math.min(Math.max(...matrix.map((r) => r.length)), 30);
  const pad = (r: string[]) => Array.from({ length: width }, (_, i) => (r[i] ?? "").slice(0, 500));
  return { headers: pad(matrix[0]).map((h, i) => h.trim() || `Columna ${i + 1}`), rows: matrix.slice(1).map(pad) };
}

export type ImportRowType = "EXPENSE" | "INCOME" | "REFUND" | "SKIP";

export interface AnalyzedRow {
  index: number;
  date: string | null;
  description: string;
  amount: string | null;
  type: ImportRowType;
  categoryId: string | null;
  categorySource: "file" | "history" | "keyword" | null;
  notes: string | null;
  errors: string[];
  duplicateOf: { id: string; date: string; description: string } | null;
  duplicateInFile: number | null;
}

/** Valida, detecta duplicados y sugiere categorías. No escribe nada. */
export async function analyzeImport(userId: string, accountId: string, mapping: ColumnMapping, rows: string[][]): Promise<AnalyzedRow[]> {
  const account = await db.account.findFirst({ where: { id: accountId, userId } });
  if (!account) throw new DomainError("Cuenta no encontrada");
  if (account.status !== "ACTIVE") throw new DomainError("La cuenta está archivada");
  const isCard = account.type === "CREDIT_CARD";
  const normalized = rows.map((r, i) => normalizeRow(r, i, mapping));

  const [categories, history] = await Promise.all([
    db.category.findMany({ where: { userId, archived: false }, select: { id: true, name: true, kind: true } }),
    db.transaction.findMany({
      where: { userId, categoryId: { not: null }, type: { in: ["INCOME", "EXPENSE"] } },
      select: { description: true, categoryId: true, type: true },
      orderBy: { date: "desc" },
      take: 3000,
    }),
  ]);
  const historyMap = new Map<string, string>();
  for (const h of history) {
    const key = `${h.type}:${merchantKey(h.description)}`;
    if (!historyMap.has(key)) historyMap.set(key, h.categoryId!);
  }

  const dates = normalized.map((r) => r.date).filter(Boolean) as string[];
  const existing = dates.length
    ? await db.transaction.findMany({
        where: {
          userId,
          accountId,
          status: { not: "VOID" },
          date: { gte: addDays(parseISODate(dates.reduce((a, b) => (a < b ? a : b))), -3), lte: addDays(parseISODate(dates.reduce((a, b) => (a > b ? a : b))), 3) },
        },
        select: { id: true, date: true, description: true, amount: true },
      })
    : [];

  const seen: { index: number; date: Date; amount: string; description: string }[] = [];
  return normalized.map((r) => {
    // En tarjetas, un abono suele ser el pago desde otra cuenta: se omite salvo que el usuario lo marque como reembolso.
    let type: ImportRowType = r.type === "EXPENSE" ? "EXPENSE" : r.type === "INCOME" ? (isCard ? "SKIP" : "INCOME") : "SKIP";
    const suggestion = r.type ? suggestCategory(r, categories, historyMap) : { categoryId: null, source: null };
    let duplicateOf: AnalyzedRow["duplicateOf"] = null;
    let duplicateInFile: number | null = null;
    if (r.date && r.amount) {
      const candidate = { date: parseISODate(r.date), amount: r.amount, accountId, description: r.description };
      const match = existing.find((e) => isLikelyDuplicate(candidate, { ...e, amount: e.amount.toString(), accountId }));
      if (match) duplicateOf = { id: match.id, date: match.date.toISOString().slice(0, 10), description: match.description };
      const inFile = seen.find((s) => s.date.getTime() === candidate.date.getTime() && s.amount === r.amount && s.description === r.description);
      if (inFile) duplicateInFile = inFile.index;
      seen.push({ index: r.index, date: candidate.date, amount: r.amount, description: r.description });
    }
    if (r.errors.length || duplicateOf || duplicateInFile !== null) type = "SKIP";
    return {
      index: r.index, date: r.date, description: r.description, amount: r.amount, type,
      categoryId: suggestion.categoryId, categorySource: suggestion.source, notes: r.notes, errors: r.errors, duplicateOf, duplicateInFile,
    };
  });
}

export interface CommitRow {
  date: string;
  description: string;
  amount: string;
  type: "EXPENSE" | "INCOME" | "REFUND";
  categoryId: string;
  notes: string | null;
}

/** Registra las filas confirmadas en un lote. Cada fila pasa por el motor de transacciones. */
export async function commitImport(userId: string, accountId: string, fileName: string, rows: CommitRow[], totalRows: number) {
  const batch = await db.importBatch.create({ data: { userId, accountId, fileName, rowCount: totalRows, importedCount: 0, skippedCount: totalRows } });
  let imported = 0;
  const failures: { row: number; error: string }[] = [];
  for (const [i, row] of rows.entries()) {
    try {
      await createTransaction(
        userId,
        {
          date: row.date, description: row.description, amount: row.amount, type: row.type, status: "CLEARED", accountId,
          destinationAccountId: null, categoryId: row.categoryId, subcategoryId: null, paymentMethod: "OTHER", notes: row.notes,
          isExtraordinary: false, goalId: null, installmentMonths: null, force: true,
        },
        { importBatchId: batch.id },
      );
      imported++;
    } catch (error) {
      failures.push({ row: i + 1, error: error instanceof DomainError ? error.message : "Error inesperado" });
    }
  }
  await db.importBatch.update({ where: { id: batch.id }, data: { importedCount: imported, skippedCount: totalRows - imported } });
  if (rows.length) await refreshComputedStatements(userId, [accountId], parseISODate(rows.map((r) => r.date).sort()[0]));
  await audit({ userId, action: "import", entity: "ImportBatch", entityId: batch.id, metadata: { imported, failed: failures.length } });
  return { batchId: batch.id, imported, skipped: totalRows - imported, failures };
}

export async function undoImport(userId: string, batchId: string) {
  const batch = await db.importBatch.findFirst({ where: { id: batchId, userId } });
  if (!batch) throw new DomainError("Importación no encontrada");
  const affected = await db.transaction.findMany({ where: { userId, importBatchId: batchId }, select: { date: true, accountId: true, destinationAccountId: true } });
  const res = await db.transaction.deleteMany({ where: { userId, importBatchId: batchId, debtPaymentId: null } });
  // Un estado de cuenta pudo confirmar movimientos pendientes (p. ej. de correos): vuelven a pendientes.
  if (batch.confirmedTransactionIds.length) {
    await db.transaction.updateMany({ where: { userId, id: { in: batch.confirmedTransactionIds }, status: "CLEARED" }, data: { status: "PENDING" } });
  }
  // El corte importado del banco se elimina en cascada con el lote; Cauce lo recalcula en el mantenimiento.
  await db.importBatch.delete({ where: { id: batchId } });
  const from = [batch.periodStart, ...affected.map((t) => t.date)].filter((x): x is Date => !!x).sort((a, b) => a.getTime() - b.getTime())[0];
  if (from) {
    const accounts = [batch.accountId, ...affected.flatMap((t) => [t.accountId, t.destinationAccountId]).filter((x): x is string => !!x)];
    await refreshComputedStatements(userId, [...new Set(accounts)], from);
  }
  await audit({ userId, action: "delete", entity: "ImportBatch", entityId: batchId, metadata: { removed: res.count } });
  return res.count;
}

export async function listImportBatches(userId: string) {
  return db.importBatch.findMany({
    where: { userId },
    include: { account: { select: { name: true } }, _count: { select: { transactions: true } } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
}
