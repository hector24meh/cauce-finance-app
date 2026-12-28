import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { ColumnMapping } from "@/lib/import";
import { listAccountsWithBalances } from "@/services/account-service";
import { analyzeImport, commitImport, parseSpreadsheet, undoImport } from "@/services/import-service";
import { createTransaction } from "@/services/transaction-service";
import { category, createAccount, createUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const CSV = [
  "Fecha,Concepto,Cargo,Abono",
  "05/03/2026,WALMART SUC 1234,845.30,",
  "06/03/2026,NOMINA EMPRESA SA,,15000.00",
  "06/03/2026,NOMINA EMPRESA SA,,15000.00",
  "07/03/2026,Netflix.com,299.00,",
  "fecha mala,Algo,10,",
].join("\n");

describe("importación de estados de cuenta", () => {
  it("analiza, detecta duplicados, importa y revierte", async () => {
    const u = await createUser("imp@test.mx");
    const bank = await createAccount(u.id, "Banco", "CHECKING", "1000");
    const food = await category(u.id, "Alimentación");
    // Ya existe el cargo de Walmart (registrado a mano dos días antes)
    await createTransaction(u.id, { date: "2026-03-04", description: "Walmart", amount: "845.30", type: "EXPENSE", status: "CLEARED", accountId: bank.id, destinationAccountId: null, categoryId: food.id, subcategoryId: null, paymentMethod: "DEBIT_CARD", notes: null, isExtraordinary: false, goalId: null, installmentMonths: null, force: true });

    const parsed = await parseSpreadsheet("estado.csv", new TextEncoder().encode(CSV).buffer as ArrayBuffer);
    expect(parsed.headers).toEqual(["Fecha", "Concepto", "Cargo", "Abono"]);
    const mapping: ColumnMapping = { date: 0, description: 1, amountMode: "split", debit: 2, credit: 3, dateFormat: "auto", sign: "negative_is_expense" };
    const rows = await analyzeImport(u.id, bank.id, mapping, parsed.rows);

    expect(rows[0].duplicateOf).not.toBeNull(); // Walmart ya existe
    expect(rows[0].type).toBe("SKIP");
    expect(rows[1]).toMatchObject({ type: "INCOME", amount: "15000.00", date: "2026-03-06" });
    expect(rows[2].duplicateInFile).toBe(1);
    expect(rows[3].categorySource).toBe("keyword"); // Netflix → Suscripciones
    expect(rows[4].errors).toContain("Fecha no reconocida");

    const toImport = rows.filter((r) => r.type !== "SKIP").map((r) => ({ date: r.date!, description: r.description, amount: r.amount!, type: r.type as "EXPENSE" | "INCOME", categoryId: r.categoryId!, notes: null }));
    expect(toImport).toHaveLength(2);
    const result = await commitImport(u.id, bank.id, "estado.csv", toImport, rows.length);
    expect(result).toMatchObject({ imported: 2, skipped: 3, failures: [] });
    expect((await listAccountsWithBalances(u.id))[0].balance.toFixed(2)).toBe("14855.70"); // 1000 − 845.30 + 15000 − 299

    expect(await undoImport(u.id, result.batchId)).toBe(2);
    expect((await listAccountsWithBalances(u.id))[0].balance.toFixed(2)).toBe("154.70");
  });

  it("rechaza importar en cuentas ajenas", async () => {
    const a = await createUser("a@test.mx");
    const b = await createUser("b@test.mx");
    const bank = await createAccount(a.id, "Banco A");
    await expect(analyzeImport(b.id, bank.id, { date: 0, description: 1, amountMode: "signed", amount: 2, dateFormat: "auto", sign: "negative_is_expense" }, [["2026-03-01", "x", "-1"]])).rejects.toThrow("no encontrada");
  });
});
