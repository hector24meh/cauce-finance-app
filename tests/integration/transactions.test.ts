import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate } from "@/lib/dates";
import { computeBalance, type LedgerEntry } from "@/lib/finance/ledger";
import { monthlyIncomeExpense, netEffectsByAccount } from "@/repositories/ledger-repository";
import { balanceSheet, listAccountsWithBalances } from "@/services/account-service";
import { createTransaction, deleteTransactions, listTransactions, updateTransaction } from "@/services/transaction-service";
import { transactionQuerySchema, type TransactionInput } from "@/schemas/transaction";
import { category, createAccount, createUser, resetDb } from "./helpers";

function input(partial: Partial<TransactionInput> & Pick<TransactionInput, "type" | "amount" | "accountId">): TransactionInput {
  return {
    date: "2026-03-10",
    description: "Movimiento",
    status: "CLEARED",
    paymentMethod: "OTHER",
    isExtraordinary: false,
    destinationAccountId: null,
    categoryId: null,
    subcategoryId: null,
    notes: null,
    goalId: null,
    installmentMonths: null,
    force: true,
    ...partial,
  };
}

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("libro mayor en base de datos", () => {
  it("saldos SQL coinciden con la lógica pura y no hay doble contabilización", async () => {
    const u = await createUser("a@test.mx");
    const bank = await createAccount(u.id, "Banco", "CHECKING", "1000");
    const card = await createAccount(u.id, "Tarjeta", "CREDIT_CARD");
    const savings = await createAccount(u.id, "Ahorro", "SAVINGS");
    const salary = await category(u.id, "Salario");
    const food = await category(u.id, "Alimentación");

    await createTransaction(u.id, input({ type: "INCOME", amount: "30000", accountId: bank.id, categoryId: salary.id, description: "Nómina" }));
    await createTransaction(u.id, input({ type: "EXPENSE", amount: "2500.75", accountId: card.id, categoryId: food.id, description: "Súper" }));
    await createTransaction(u.id, input({ type: "CARD_PAYMENT", amount: "2500.75", accountId: bank.id, destinationAccountId: card.id, description: "Pago tarjeta" }));
    await createTransaction(u.id, input({ type: "TRANSFER", amount: "5000", accountId: bank.id, destinationAccountId: savings.id, description: "Ahorro" }));
    await createTransaction(u.id, input({ type: "REFUND", amount: "500", accountId: card.id, categoryId: food.id, description: "Devolución" }));
    await createTransaction(u.id, input({ type: "EXPENSE", amount: "100", accountId: bank.id, categoryId: food.id, status: "PENDING", description: "Pendiente" }));
    await createTransaction(u.id, input({ type: "ADJUSTMENT", amount: "-0.25", accountId: bank.id, description: "Ajuste" }));

    const accounts = await listAccountsWithBalances(u.id);
    const byName = Object.fromEntries(accounts.map((a) => [a.name, a]));
    expect(byName.Banco.balance.toFixed(2)).toBe("23499.00");
    expect(byName.Banco.projectedBalance.toFixed(2)).toBe("23399.00");
    expect(byName.Tarjeta.balance.toFixed(2)).toBe("500.00"); // saldo a favor tras la devolución
    expect(byName.Ahorro.balance.toFixed(2)).toBe("5000.00");

    // Comparación contra la implementación pura
    const all = (await db.transaction.findMany({ where: { userId: u.id } })) as unknown as LedgerEntry[];
    for (const a of accounts) expect(a.balance.toFixed(2)).toBe(computeBalance(a.initialBalance, a.id, all).toFixed(2));

    const [m] = await monthlyIncomeExpense(u.id, { from: parseISODate("2026-03-01"), to: parseISODate("2026-03-31") });
    expect(m.income.toFixed(2)).toBe("30000.00");
    expect(m.expense.toFixed(2)).toBe("2000.75"); // compra − devolución; pago de tarjeta NO es gasto

    const sheet = await balanceSheet(u.id);
    expect(sheet.netWorth.toFixed(2)).toBe("28999.00");
  });

  it("valida reglas de negocio por tipo", async () => {
    const u = await createUser("b@test.mx");
    const bank = await createAccount(u.id, "Banco");
    const card = await createAccount(u.id, "Tarjeta", "CREDIT_CARD");
    const salary = await category(u.id, "Salario");
    const food = await category(u.id, "Alimentación");
    await expect(createTransaction(u.id, input({ type: "EXPENSE", amount: "10", accountId: bank.id, categoryId: salary.id }))).rejects.toThrow("categoría de gasto");
    await expect(createTransaction(u.id, input({ type: "EXPENSE", amount: "10", accountId: bank.id }))).rejects.toThrow("categoría");
    await expect(createTransaction(u.id, input({ type: "TRANSFER", amount: "10", accountId: bank.id, destinationAccountId: card.id }))).rejects.toThrow("Pago de tarjeta");
    await expect(createTransaction(u.id, input({ type: "CARD_PAYMENT", amount: "10", accountId: bank.id, destinationAccountId: bank.id }))).rejects.toThrow();
    await expect(createTransaction(u.id, input({ type: "DEBT_PAYMENT", amount: "10", accountId: bank.id }))).rejects.toThrow("Deudas");
    await expect(createTransaction(u.id, input({ type: "EXPENSE", amount: "1200", accountId: bank.id, categoryId: food.id, installmentMonths: 12 }))).rejects.toThrow("meses sin intereses");
  });

  it("detecta duplicados salvo confirmación explícita", async () => {
    const u = await createUser("c@test.mx");
    const bank = await createAccount(u.id, "Banco");
    const food = await category(u.id, "Alimentación");
    const base = input({ type: "EXPENSE", amount: "845.30", accountId: bank.id, categoryId: food.id, description: "WALMART SUC 1234", force: false });
    expect((await createTransaction(u.id, base)).status).toBe("created");
    const dup = await createTransaction(u.id, { ...base, date: "2026-03-12", description: "Walmart suc 9876" });
    expect(dup.status).toBe("duplicate");
    expect((await createTransaction(u.id, { ...base, date: "2026-03-12", force: true })).status).toBe("created");
    expect((await createTransaction(u.id, { ...base, date: "2026-03-20" })).status).toBe("created"); // fuera de ventana
  });

  it("registra MSI y aportaciones a metas ligadas a la transacción", async () => {
    const u = await createUser("d@test.mx");
    const bank = await createAccount(u.id, "Banco");
    const card = await createAccount(u.id, "Tarjeta", "CREDIT_CARD");
    const savings = await createAccount(u.id, "Ahorro", "SAVINGS");
    const shopping = await category(u.id, "Compras");
    const goal = await db.savingsGoal.create({
      data: { userId: u.id, name: "Viaje", kind: "TRAVEL", targetAmount: "30000", startDate: parseISODate("2026-01-01"), targetDate: parseISODate("2026-12-01"), monthlyContribution: "2500", accountId: savings.id },
    });
    const msi = await createTransaction(u.id, input({ type: "EXPENSE", amount: "12000", accountId: card.id, categoryId: shopping.id, installmentMonths: 12 }));
    if (msi.status !== "created") throw new Error();
    const plan = await db.installment.findUniqueOrThrow({ where: { transactionId: msi.id } });
    expect(plan.months).toBe(12);
    expect(plan.firstDueDate.toISOString().slice(0, 10)).toBe("2026-04-25");

    await expect(createTransaction(u.id, input({ type: "GOAL_CONTRIBUTION", amount: "2500", accountId: bank.id, destinationAccountId: card.id, goalId: goal.id }))).rejects.toThrow();
    const c = await createTransaction(u.id, input({ type: "GOAL_CONTRIBUTION", amount: "2500", accountId: bank.id, destinationAccountId: savings.id, goalId: goal.id }));
    if (c.status !== "created") throw new Error();
    expect((await db.goalContribution.findUniqueOrThrow({ where: { transactionId: c.id } })).amount.toFixed(2)).toBe("2500.00");

    // Convertir la aportación en transferencia elimina el registro de la meta
    await updateTransaction(u.id, c.id, input({ type: "TRANSFER", amount: "2500", accountId: bank.id, destinationAccountId: savings.id }));
    expect(await db.goalContribution.count({ where: { goalId: goal.id } })).toBe(0);
  });
});

describe("aislamiento por usuario", () => {
  it("un usuario no puede leer, usar ni borrar datos de otro", async () => {
    const alice = await createUser("alice@test.mx");
    const bob = await createUser("bob@test.mx");
    const aliceBank = await createAccount(alice.id, "Banco A", "CHECKING", "100");
    const bobBank = await createAccount(bob.id, "Banco B", "CHECKING", "999");
    const aliceFood = await category(alice.id, "Alimentación");
    const bobFood = await category(bob.id, "Alimentación");
    const t = await createTransaction(alice.id, input({ type: "EXPENSE", amount: "50", accountId: aliceBank.id, categoryId: aliceFood.id }));
    if (t.status !== "created") throw new Error();

    // Bob intenta usar la cuenta o categoría de Alice
    await expect(createTransaction(bob.id, input({ type: "EXPENSE", amount: "1", accountId: aliceBank.id, categoryId: bobFood.id }))).rejects.toThrow("no encontrada");
    await expect(createTransaction(bob.id, input({ type: "EXPENSE", amount: "1", accountId: bobBank.id, categoryId: aliceFood.id }))).rejects.toThrow("no encontrada");
    await expect(createTransaction(bob.id, input({ type: "TRANSFER", amount: "1", accountId: bobBank.id, destinationAccountId: aliceBank.id }))).rejects.toThrow();
    // Bob intenta editar o borrar el movimiento de Alice
    await expect(updateTransaction(bob.id, t.id, input({ type: "EXPENSE", amount: "1", accountId: bobBank.id, categoryId: bobFood.id }))).rejects.toThrow("no encontrado");
    expect(await deleteTransactions(bob.id, [t.id])).toBe(0);
    expect(await db.transaction.count({ where: { id: t.id } })).toBe(1);

    // Listados y agregados sólo devuelven lo propio
    const bobList = await listTransactions(bob.id, transactionQuerySchema.parse({}));
    expect(bobList.total).toBe(0);
    const bobEffects = await netEffectsByAccount(bob.id);
    expect(bobEffects.has(aliceBank.id)).toBe(false);
    expect((await listAccountsWithBalances(bob.id)).map((a) => a.name)).toEqual(["Banco B"]);
  });
});
