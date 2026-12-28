import { describe, expect, it } from "vitest";
import { guessMapping, normalizeRow, parseDate, suggestCategory, type ColumnMapping } from "@/lib/import";

describe("fechas de estados de cuenta", () => {
  it("reconoce formatos comunes", () => {
    expect(parseDate("2026-03-05")).toBe("2026-03-05");
    expect(parseDate("05/03/2026")).toBe("2026-03-05"); // día/mes en México
    expect(parseDate("25/12/2025")).toBe("2025-12-25");
    expect(parseDate("12/25/2025")).toBe("2025-12-25"); // inequívoco: 25 no es mes
    expect(parseDate("03/05/2026", "MDY")).toBe("2026-03-05");
    expect(parseDate("5-mar-2026")).toBe("2026-03-05");
    expect(parseDate("05 DIC 25")).toBe("2025-12-05");
    expect(parseDate("46086")).toBe("2026-03-05"); // serial de Excel
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("ayer")).toBeNull();
  });
});

describe("normalización de filas", () => {
  const signed: ColumnMapping = { date: 0, description: 1, amountMode: "signed", amount: 2, dateFormat: "auto", sign: "negative_is_expense" };
  it("monto con signo (convención bancaria)", () => {
    const r = normalizeRow(["05/03/2026", "WALMART SUC 1234", "-845.30"], 0, signed);
    expect(r).toMatchObject({ date: "2026-03-05", amount: "845.30", type: "EXPENSE", errors: [] });
    expect(normalizeRow(["05/03/2026", "Nómina", "$15,000.00"], 1, signed).type).toBe("INCOME");
  });
  it("convención de tarjeta: positivo = cargo", () => {
    const r = normalizeRow(["05/03/2026", "Amazon", "1299"], 0, { ...signed, sign: "positive_is_expense" });
    expect(r.type).toBe("EXPENSE");
  });
  it("columnas separadas de cargo y abono", () => {
    const map: ColumnMapping = { date: 0, description: 1, amountMode: "split", debit: 2, credit: 3, dateFormat: "auto", sign: "negative_is_expense" };
    expect(normalizeRow(["2026-03-05", "Pago", "", "2,500.00"], 0, map)).toMatchObject({ type: "INCOME", amount: "2500.00" });
    expect(normalizeRow(["2026-03-05", "Retiro", "500", ""], 0, map)).toMatchObject({ type: "EXPENSE", amount: "500.00" });
  });
  it("reporta errores por fila", () => {
    const r = normalizeRow(["fecha mala", "", "abc"], 3, signed);
    expect(r.errors).toEqual(["Fecha no reconocida", "Descripción vacía", "Monto no válido"]);
  });
  it("adivina el mapeo a partir de encabezados", () => {
    expect(guessMapping(["Fecha", "Concepto", "Cargo", "Abono", "Saldo"])).toMatchObject({ date: 0, description: 1, amountMode: "split", debit: 2, credit: 3 });
    expect(guessMapping(["Date", "Description", "Amount"])).toMatchObject({ amountMode: "signed", amount: 2 });
  });
});

describe("categorización sugerida", () => {
  const cats = [
    { id: "food", name: "Alimentación", kind: "EXPENSE" as const },
    { id: "subs", name: "Suscripciones", kind: "EXPENSE" as const },
    { id: "salary", name: "Salario", kind: "INCOME" as const },
  ];
  it("prioriza archivo, luego historial, luego palabras clave", () => {
    const history = new Map([["EXPENSE:netflix com", "food"]]);
    expect(suggestCategory({ description: "x", type: "EXPENSE", categoryHint: "alimentacion" }, cats, history)).toEqual({ categoryId: "food", source: "file" });
    expect(suggestCategory({ description: "NETFLIX.COM 8833", type: "EXPENSE", categoryHint: null }, cats, history).source).toBe("history");
    expect(suggestCategory({ description: "Spotify México", type: "EXPENSE", categoryHint: null }, cats, new Map())).toEqual({ categoryId: "subs", source: "keyword" });
    expect(suggestCategory({ description: "NOMINA EMPRESA", type: "INCOME", categoryHint: null }, cats, new Map()).categoryId).toBe("salary");
    expect(suggestCategory({ description: "Transferencia XYZ", type: "EXPENSE", categoryHint: null }, cats, new Map()).categoryId).toBeNull();
  });
});
