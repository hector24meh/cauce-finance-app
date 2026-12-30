import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate as d } from "@/lib/dates";
import { accountHistory, monthlyIncomeExpense } from "@/repositories/ledger-repository";
import { balanceSheet, listAccountsWithBalances } from "@/services/account-service";
import { dailyBalanceSeries, netWorthHistory } from "@/services/balance-history-service";
import { createTransaction } from "@/services/transaction-service";
import { category, createUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const base = { destinationAccountId: null, subcategoryId: null, paymentMethod: "TRANSFER" as const, notes: null, isExtraordinary: false, goalId: null, installmentMonths: null, force: true };

describe("movimientos anteriores a la apertura de la cuenta", () => {
  it("cuentan como gasto de su mes pero no vuelven a restarse del saldo", async () => {
    const u = await createUser("apertura@test.mx");
    const other = await category(u.id, "Otros");
    // Cuenta registrada el 28 de diciembre con el saldo de ese día.
    const bank = await db.account.create({ data: { userId: u.id, name: "Nómina", type: "CHECKING", initialBalance: "8856.94", openedOn: d("2026-12-28") } });
    for (const [date, amount] of [["2026-11-20", "160.00"], ["2026-12-15", "2500.00"], ["2026-12-26", "358.00"]] as const) {
      await createTransaction(u.id, { ...base, date, description: "Transferencia a tercero", amount, type: "EXPENSE", status: "CLEARED", accountId: bank.id, categoryId: other.id });
    }
    // Movimiento posterior a la apertura: sí afecta el saldo.
    await createTransaction(u.id, { ...base, date: "2026-12-29", description: "Súper", amount: "100.00", type: "EXPENSE", status: "CLEARED", accountId: bank.id, categoryId: other.id });
    // Pendiente anterior a la apertura: tampoco altera el saldo con pendientes.
    await createTransaction(u.id, { ...base, date: "2026-12-20", description: "Pendiente viejo", amount: "50.00", type: "EXPENSE", status: "PENDING", accountId: bank.id, categoryId: other.id });

    const [acc] = await listAccountsWithBalances(u.id);
    expect(acc.balance.toFixed(2)).toBe("8756.94"); // 8,856.94 − 100 (sólo lo posterior a la apertura)
    expect(acc.projectedBalance.toFixed(2)).toBe("8756.94");
    expect(acc.effectiveInitial.toFixed(2)).toBe("11874.94"); // base reconstruida: 8,856.94 + 3,018

    // El gasto sí aparece en su mes.
    const dec = await monthlyIncomeExpense(u.id, { from: d("2026-12-01"), to: d("2026-12-31") });
    expect(dec[0].expense.toFixed(2)).toBe("2958.00");

    // Saldos históricos reconstruidos hacia atrás.
    expect((await listAccountsWithBalances(u.id, { asOf: d("2026-12-27") }))[0].balance.toFixed(2)).toBe("8856.94");
    expect((await listAccountsWithBalances(u.id, { asOf: d("2026-12-14") }))[0].balance.toFixed(2)).toBe("11714.94");
    const series = await dailyBalanceSeries(u.id, [{ id: bank.id, initialBalance: acc.effectiveInitial }], d("2026-12-25"), d("2026-12-29"));
    expect(series.map((p) => p.balance.toFixed(2))).toEqual(["9214.94", "8856.94", "8856.94", "8856.94", "8756.94"]);
    const nw = await netWorthHistory(u.id, d("2026-10-01"), d("2026-12-29"));
    expect(nw.map((p) => [p.month, p.netWorth.toFixed(2)])).toEqual([["2026-10", "0.00"], ["2026-11", "11714.94"], ["2026-12", "8756.94"]]);
    expect((await balanceSheet(u.id)).netWorth.toFixed(2)).toBe("8756.94");

    // Historial con saldo acumulado coherente con el saldo actual.
    const history = await accountHistory(u.id, bank.id, acc.effectiveInitial, 1, 10);
    expect(history.rows.find((r) => r.status === "CLEARED")!.runningBalance!.toFixed(2)).toBe("8756.94");
  });

  it("no cambia nada para cuentas abiertas antes de sus movimientos (caso normal)", async () => {
    const u = await createUser("normal@test.mx");
    const other = await category(u.id, "Otros");
    const bank = await db.account.create({ data: { userId: u.id, name: "Banco", type: "CHECKING", initialBalance: "1000", openedOn: d("2026-01-01") } });
    await createTransaction(u.id, { ...base, date: "2026-01-01", description: "Mismo día", amount: "100", type: "EXPENSE", status: "CLEARED", accountId: bank.id, categoryId: other.id });
    const [acc] = await listAccountsWithBalances(u.id);
    expect(acc.balance.toFixed(2)).toBe("900.00");
    expect(acc.effectiveInitial.toFixed(2)).toBe("1000.00");
  });
});
