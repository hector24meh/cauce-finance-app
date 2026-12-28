import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate as d } from "@/lib/dates";
import { createBudget, duplicateBudget, getBudgetStatus } from "@/services/budget-service";
import { addContribution, createGoal, deleteContribution, listGoalsWithProgress } from "@/services/goal-service";
import { refreshNotifications } from "@/services/notification-engine";
import { createRecurring, materializeRecurring, upcomingRecurring } from "@/services/recurring-service";
import { createTransaction } from "@/services/transaction-service";
import { category, createAccount, createUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const tx = (accountId: string, categoryId: string, amount: string, date: string, type: "EXPENSE" | "REFUND" = "EXPENSE") => ({
  date, description: `Mov ${amount}`, amount, type, status: "CLEARED" as const, accountId, destinationAccountId: null, categoryId,
  subcategoryId: null, paymentMethod: "OTHER" as const, notes: null, isExtraordinary: false, goalId: null, installmentMonths: null, force: true,
});

describe("presupuestos", () => {
  it("calcula consumido neto, restante, estado y duplica al mes siguiente", async () => {
    const u = await createUser("b@test.mx");
    const bank = await createAccount(u.id, "Banco", "CHECKING", "50000");
    const food = await category(u.id, "Alimentación");
    const fun = await category(u.id, "Entretenimiento");
    const health = await category(u.id, "Salud");
    const b = await createBudget(u.id, { name: "Marzo", period: "MONTHLY", year: 2026, month: 3, totalLimit: null, alertThreshold: 80, items: [{ categoryId: food.id, limit: "5000" }, { categoryId: fun.id, limit: "1000" }] });
    await createTransaction(u.id, tx(bank.id, food.id, "4300", "2026-03-05"));
    await createTransaction(u.id, tx(bank.id, food.id, "300", "2026-03-06", "REFUND"));
    await createTransaction(u.id, tx(bank.id, fun.id, "1200", "2026-03-07"));
    await createTransaction(u.id, tx(bank.id, health.id, "800", "2026-03-08"));
    await createTransaction(u.id, tx(bank.id, food.id, "999", "2026-04-01")); // otro mes

    const s = (await getBudgetStatus(u.id, b.id, d("2026-03-15")))!;
    const foodLine = s.items.find((i) => i.category.id === food.id)!;
    expect(foodLine.spent.toFixed(2)).toBe("4000.00");
    expect(foodLine.status).toBe("warning");
    const funLine = s.items.find((i) => i.category.id === fun.id)!;
    expect(funLine.status).toBe("over");
    expect(funLine.remaining.toFixed(2)).toBe("-200.00");
    expect(s.unbudgeted.toFixed(2)).toBe("800.00");
    expect(s.overall.limit.toFixed(2)).toBe("6000.00");

    const copy = await duplicateBudget(u.id, b.id, { year: 2026, month: 4 });
    expect(await db.budgetItem.count({ where: { budgetId: copy.id } })).toBe(2);
    await expect(duplicateBudget(u.id, b.id, { year: 2026, month: 4 })).rejects.toThrow("Ya existe");

    await refreshNotifications(u.id, d("2026-03-15"));
    await refreshNotifications(u.id, d("2026-03-15"));
    const notes = await db.notification.findMany({ where: { userId: u.id } });
    expect(notes.filter((n) => n.type === "BUDGET_EXCEEDED")).toHaveLength(1); // sin duplicados
    expect(notes.filter((n) => n.type === "BUDGET_THRESHOLD")).toHaveLength(1);
  });
});

describe("metas", () => {
  it("acumula aportaciones con y sin transferencia, y marca la meta lograda", async () => {
    const u = await createUser("g@test.mx");
    const bank = await createAccount(u.id, "Banco", "CHECKING", "100000");
    const savings = await createAccount(u.id, "Ahorro", "SAVINGS");
    const goal = await createGoal(u.id, { name: "Viaje", kind: "TRAVEL", targetAmount: "10000", startDate: "2026-01-01", targetDate: "2026-11-01", priority: "MEDIUM", monthlyContribution: "1000", accountId: savings.id, color: "#1F6F5C", status: "ACTIVE" });
    await addContribution(u.id, { goalId: goal.id, date: "2026-02-01", amount: "6000", mode: "transfer", direction: "deposit", fromAccountId: bank.id, notes: null });
    await addContribution(u.id, { goalId: goal.id, date: "2026-02-10", amount: "1000", mode: "manual", direction: "withdrawal", fromAccountId: null, notes: null });
    await expect(addContribution(u.id, { goalId: goal.id, date: "2026-02-10", amount: "99999", mode: "manual", direction: "withdrawal", fromAccountId: null, notes: null })).rejects.toThrow("excede");

    let [g] = await listGoalsWithProgress(u.id, d("2026-03-01"));
    expect(g.accumulated.toFixed(2)).toBe("5000.00");
    expect(g.progress.remaining.toFixed(2)).toBe("5000.00");
    // La transferencia movió el saldo y no es gasto
    expect((await db.transaction.findFirstOrThrow({ where: { userId: u.id, type: "GOAL_CONTRIBUTION" } })).destinationAccountId).toBe(savings.id);

    await addContribution(u.id, { goalId: goal.id, date: "2026-03-01", amount: "5000", mode: "manual", direction: "deposit", fromAccountId: null, notes: null });
    expect((await db.savingsGoal.findUniqueOrThrow({ where: { id: goal.id } })).status).toBe("ACHIEVED");
    expect(await db.notification.count({ where: { userId: u.id, type: "GOAL_ACHIEVED" } })).toBe(1);

    // Borrar la aportación transferida elimina también la transacción y reabre la meta
    const linked = await db.goalContribution.findFirstOrThrow({ where: { goalId: goal.id, transactionId: { not: null } } });
    await deleteContribution(u.id, linked.id);
    expect(await db.transaction.count({ where: { userId: u.id, type: "GOAL_CONTRIBUTION" } })).toBe(0);
    [g] = await listGoalsWithProgress(u.id, d("2026-03-01"));
    expect(g.status).toBe("ACTIVE");
  });
});

describe("recurrentes", () => {
  it("materializa ocurrencias vencidas una sola vez y proyecta las siguientes", async () => {
    const u = await createUser("r@test.mx");
    const bank = await createAccount(u.id, "Banco");
    const salary = await category(u.id, "Salario");
    await createRecurring(u.id, { description: "Nómina", amount: "15000", type: "INCOME", categoryId: salary.id, subcategoryId: null, accountId: bank.id, destinationAccountId: null, paymentMethod: "TRANSFER", frequency: "SEMIMONTHLY", startDate: "2026-01-15", endDate: null, autoCreate: true, isActive: true });
    expect(await materializeRecurring(u.id, d("2026-02-20"))).toBe(3); // 15 ene, 31 ene, 15 feb
    expect(await materializeRecurring(u.id, d("2026-02-20"))).toBe(0); // idempotente
    const generated = await db.transaction.findMany({ where: { userId: u.id }, orderBy: { date: "asc" } });
    expect(generated.map((t) => t.date.toISOString().slice(0, 10))).toEqual(["2026-01-15", "2026-01-31", "2026-02-15"]);
    expect(generated.every((t) => t.status === "PENDING")).toBe(true);
    const next = await upcomingRecurring(u.id, d("2026-02-20"), d("2026-03-31"));
    expect(next.map((o) => o.date.toISOString().slice(0, 10))).toEqual(["2026-02-28", "2026-03-15", "2026-03-31"]);
  });
});
