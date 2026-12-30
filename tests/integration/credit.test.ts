import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate as d } from "@/lib/dates";
import { monthlyIncomeExpense } from "@/repositories/ledger-repository";
import { balanceSheet, listAccountsWithBalances } from "@/services/account-service";
import { closeStatements, listCreditCards } from "@/services/credit-card-service";
import { createDebt, deleteDebtPayment, listDebts, registerDebtPayment } from "@/services/debt-service";
import { upcomingObligations } from "@/services/obligations-service";
import { createRecurring } from "@/services/recurring-service";
import { createTransaction } from "@/services/transaction-service";
import { category, createAccount, createUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const base = { status: "CLEARED" as const, destinationAccountId: null, categoryId: null, subcategoryId: null, paymentMethod: "OTHER" as const, notes: null, isExtraordinary: false, goalId: null, installmentMonths: null, force: true };

describe("deudas", () => {
  it("separa capital (no gasto) e intereses (gasto) y recalcula el saldo", async () => {
    const u = await createUser("debt@test.mx");
    const bank = await createAccount(u.id, "Banco", "CHECKING", "100000");
    const debt = await createDebt(u.id, { name: "Auto", kind: "AUTO", lender: "Banco", originalAmount: "240000", annualInterestRate: "12", termPeriods: 48, frequency: "MONTHLY", startDate: "2026-01-01", firstPaymentDate: "2026-02-01", paymentAmount: null, paymentAccountId: bank.id, notes: null });
    expect(debt.paymentAmount.toFixed(2)).toBe("6320.12");

    await registerDebtPayment(u.id, { debtId: debt.id, date: "2026-02-01", amount: "6320.12", fromAccountId: bank.id, isExtra: false, principal: null, interest: null, notes: null });
    const txs = await db.transaction.findMany({ where: { userId: u.id }, orderBy: { type: "asc" } });
    expect(txs.map((t) => [t.type, t.amount.toFixed(2)])).toEqual([["EXPENSE", "2400.00"], ["DEBT_PAYMENT", "3920.12"]]);

    const [m] = await monthlyIncomeExpense(u.id, { from: d("2026-02-01"), to: d("2026-02-28") });
    expect(m.expense.toFixed(2)).toBe("2400.00"); // sólo el interés es gasto
    const [acc] = await listAccountsWithBalances(u.id);
    expect(acc.balance.toFixed(2)).toBe("93679.88");

    await registerDebtPayment(u.id, { debtId: debt.id, date: "2026-02-15", amount: "50000", fromAccountId: bank.id, isExtra: true, principal: null, interest: null, notes: null });
    let [summary] = await listDebts(u.id, d("2026-02-20"));
    expect(summary.outstanding.toFixed(2)).toBe("186079.88");
    expect(summary.remaining!.periods).toBeLessThan(47);
    expect((await balanceSheet(u.id)).loanDebt.toFixed(2)).toBe("186079.88");

    await expect(registerDebtPayment(u.id, { debtId: debt.id, date: "2026-03-01", amount: "999999", fromAccountId: bank.id, isExtra: true, principal: null, interest: null, notes: null })).rejects.toThrow("excede");

    const extra = await db.debtPayment.findFirstOrThrow({ where: { debtId: debt.id, isExtra: true } });
    await deleteDebtPayment(u.id, extra.id);
    [summary] = await listDebts(u.id, d("2026-02-20"));
    expect(summary.outstanding.toFixed(2)).toBe("236079.88");
    expect(await db.transaction.count({ where: { userId: u.id } })).toBe(2);
  });
});

describe("tarjetas y MSI", () => {
  it("genera estados de cuenta con pago sin intereses que excluye MSI no facturados", async () => {
    const u = await createUser("card@test.mx");
    const bank = await createAccount(u.id, "Banco", "CHECKING", "50000");
    const card = await createAccount(u.id, "Tarjeta", "CREDIT_CARD"); // corte día 5, pago +20
    const shop = await category(u.id, "Compras");
    const food = await category(u.id, "Alimentación");
    await createTransaction(u.id, { ...base, date: "2026-01-10", description: "Laptop", amount: "12000", type: "EXPENSE", accountId: card.id, categoryId: shop.id, installmentMonths: 12 });
    await createTransaction(u.id, { ...base, date: "2026-01-20", description: "Súper", amount: "3000", type: "EXPENSE", accountId: card.id, categoryId: food.id });

    expect(await closeStatements(u.id, d("2026-02-10"))).toBe(2); // cortes 5 ene y 5 feb
    expect(await closeStatements(u.id, d("2026-02-10"))).toBe(0); // idempotente
    const st = await db.creditCardStatement.findFirstOrThrow({ where: { userId: u.id, periodEnd: d("2026-02-05") } });
    expect(st.closingBalance.toFixed(2)).toBe("15000.00");
    // 15,000 − 11 mensualidades futuras (11,000) = 4,000 (= 3,000 súper + 1,000 primera mensualidad)
    expect(st.noInterestPayment.toFixed(2)).toBe("4000.00");
    expect(st.dueDate.toISOString().slice(0, 10)).toBe("2026-02-25");

    // Mínimo = 1.25 % × 50,000 (625) + MSI del periodo (1,000) = 1,625. Un pago de 2,000 cubre el mínimo.
    expect(st.minimumPayment.toFixed(2)).toBe("1625.00");
    await createTransaction(u.id, { ...base, date: "2026-02-12", description: "Pago", amount: "2000", type: "CARD_PAYMENT", accountId: bank.id, destinationAccountId: card.id });
    const [summary] = await listCreditCards(u.id, d("2026-02-15"));
    expect(summary.latestStatement!.remainingNoInterest.toFixed(2)).toBe("2000.00");
    expect(summary.latestStatement!.status).toBe("minimum");
    expect(summary.unbilledMSI.toFixed(2)).toBe("11000.00");

    // Una regla recurrente de pago de tarjeta NO duplica la obligación del estado de cuenta
    await createRecurring(u.id, { description: "Pago tarjeta", amount: "4000", type: "CARD_PAYMENT", categoryId: null, subcategoryId: null, accountId: bank.id, destinationAccountId: card.id, paymentMethod: "TRANSFER", frequency: "MONTHLY", startDate: "2026-02-20", endDate: null, autoCreate: false, isActive: true });
    const obligations = await upcomingObligations(u.id, d("2026-02-15"), 30);
    expect(obligations.filter((o) => o.title.includes("Tarjeta") || o.title.includes("tarjeta"))).toHaveLength(1);

    // Gasto del periodo: la compra MSI se reconoce completa y el pago no es gasto
    const [jan] = await monthlyIncomeExpense(u.id, { from: d("2026-01-01"), to: d("2026-01-31") });
    expect(jan.expense.toFixed(2)).toBe("15000.00");
    const feb = await monthlyIncomeExpense(u.id, { from: d("2026-02-01"), to: d("2026-02-28") });
    expect(feb).toHaveLength(0);
  });
});

describe("estados de cuenta anteriores al alta de la tarjeta", () => {
  it("se muestran como históricos: sin pago pendiente, sin aviso de vencido y sin obligaciones", async () => {
    const { refreshNotifications } = await import("@/services/notification-engine");
    await import("@/services/notification-generators");
    const u = await createUser("historico@test.mx");
    const card = await createAccount(u.id, "Nu", "CREDIT_CARD", "-18168.41");
    // Dada de alta en Cauce el 28 dic 2026; se importa el estado de cuenta de enero 2026.
    await db.account.update({ where: { id: card.id }, data: { openedOn: d("2026-12-28") } });
    const cc = await db.creditCard.update({ where: { accountId: card.id }, data: { statementDay: 13, paymentDueDays: 13 } });
    const batch = await db.importBatch.create({ data: { userId: u.id, accountId: card.id, fileName: "enero.pdf", rowCount: 0, importedCount: 0, skippedCount: 0, kind: "STATEMENT" } });
    await db.creditCardStatement.create({
      data: { userId: u.id, creditCardId: cc.id, periodStart: d("2025-12-14"), periodEnd: d("2026-01-13"), dueDate: d("2026-01-26"), closingBalance: "12509.46", purchases: "3326.14", payments: "3301.78", noInterestPayment: "1091.26", minimumPayment: "1513.58", importBatchId: batch.id },
    });

    const today = d("2026-12-30");
    const [c] = await listCreditCards(u.id, today);
    expect(c.statements[0].status).toBe("historical");
    expect(c.statements[0].remainingNoInterest.toFixed(2)).toBe("0.00");
    expect(c.latestStatement).toBeNull();
    expect(c.lastHistorical?.periodEnd.toISOString().slice(0, 10)).toBe("2026-01-13");
    expect(c.interestIfMinimum.toFixed(2)).toBe("0.00");
    expect(c.debt.toFixed(2)).toBe("18168.41"); // el saldo de alta no cambia

    await refreshNotifications(u.id, today);
    expect(await db.notification.count({ where: { userId: u.id, type: "CARD_DUE" } })).toBe(0);
    expect((await upcomingObligations(u.id, today, 30)).filter((o) => o.kind === "card")).toHaveLength(0);
  });
});
