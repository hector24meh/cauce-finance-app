import "server-only";
import ExcelJS from "exceljs";
import Papa from "papaparse";

export interface ExportColumn<T> {
  header: string;
  value: (row: T) => string | number | null;
  /** Formato numérico de Excel (p. ej. moneda). */
  numFmt?: string;
  width?: number;
}

export const MONEY_FMT = '"$"#,##0.00;[Red]-"$"#,##0.00';

/**
 * Neutraliza inyección de fórmulas (CSV/Excel injection): un texto que empieza con
 * = + - @ o tabulador se interpretaría como fórmula al abrirse en una hoja de cálculo.
 */
export function sanitizeCell(value: string | number | null): string | number | null {
  if (typeof value !== "string") return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function toCSV<T>(rows: T[], columns: ExportColumn<T>[]): string {
  const data = rows.map((r) => columns.map((c) => sanitizeCell(c.value(r))));
  // BOM para que Excel detecte UTF-8 (acentos).
  return "﻿" + Papa.unparse({ fields: columns.map((c) => c.header), data });
}

export async function toXLSX(sheets: { name: string; rows: unknown[]; columns: ExportColumn<never>[] }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Cauce";
  wb.created = new Date();
  for (const sheet of sheets) {
    const ws = wb.addWorksheet(sheet.name.slice(0, 31));
    ws.columns = sheet.columns.map((c) => ({ header: c.header, width: c.width ?? Math.max(c.header.length + 4, 14), style: c.numFmt ? { numFmt: c.numFmt } : {} }));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    for (const row of sheet.rows) ws.addRow(sheet.columns.map((c) => sanitizeCell(c.value(row as never))));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function fileResponse(body: string | Buffer, filename: string, type: "csv" | "xlsx" | "pdf"): Response {
  const contentType =
    type === "csv" ? "text/csv; charset=utf-8" : type === "xlsx" ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/pdf";
  return new Response(body as BodyInit, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
