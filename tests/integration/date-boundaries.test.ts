import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate as d } from "@/lib/dates";
import { expenseByCategoryMonth, monthlyIncomeExpense, netEffectsByAccount } from "@/repositories/ledger-repository";
import { createTransaction } from "@/services/transaction-service";
import { category, createAccount, createUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

/**
 * Regresión: las fechas en SQL crudo deben respetar el día calendario sin importar la zona
 * horaria de la sesión de PostgreSQL (antes, un Date se convertía con la zona local y se
 * desplazaba un día en UTC−6).
 */
describe("bordes de mes y zona horaria", () => {
  it("cuenta los movimientos del último y primer día en su mes correcto", async () => {
    await db.$executeRawUnsafe(`SET TIME ZONE 'America/Mexico_City'`);
    const u = await createUser("tz@test.mx");
    const bank = await createAccount(u.id, "Banco");
    const salary = await category(u.id, "Salario");
    const food = await category(u.id, "Alimentación");
    const base = { status: "CLEARED" as const, destinationAccountId: null, subcategoryId: null, paymentMethod: "OTHER" as const, notes: null, isExtraordinary: false, goalId: null, installmentMonths: null, force: true };
    await createTransaction(u.id, { ...base, date: "2026-11-30", description: "Quincena nov", amount: "15000", type: "INCOME", accountId: bank.id, categoryId: salary.id });
    await createTransaction(u.id, { ...base, date: "2026-12-01", description: "Súper", amount: "800", type: "EXPENSE", accountId: bank.id, categoryId: food.id });
    await createTransaction(u.id, { ...base, date: "2026-12-31", description: "Quincena dic", amount: "15000", type: "INCOME", accountId: bank.id, categoryId: salary.id });
    await createTransaction(u.id, { ...base, date: "2027-01-01", description: "Año nuevo", amount: "500", type: "EXPENSE", accountId: bank.id, categoryId: food.id });

    const dec = await monthlyIncomeExpense(u.id, { from: d("2026-12-01"), to: d("2026-12-31") });
    expect(dec).toHaveLength(1);
    expect(dec[0].income.toFixed(2)).toBe("15000.00");
    expect(dec[0].expense.toFixed(2)).toBe("800.00");
    const cats = await expenseByCategoryMonth(u.id, { from: d("2026-12-01"), to: d("2026-12-31") });
    expect(cats.map((c) => c.month)).toEqual(["2026-12"]);
    const asOfNov = await netEffectsByAccount(u.id, d("2026-11-30"));
    expect(asOfNov.get(bank.id)!.cleared.toFixed(2)).toBe("15000.00");
  });
});
