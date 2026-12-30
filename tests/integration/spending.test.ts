import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate as d } from "@/lib/dates";
import { createGoal } from "@/services/goal-service";
import { getInsights } from "@/services/insights-service";
import { createRecurring } from "@/services/recurring-service";
import { currentPayCycle, getSpendingPower } from "@/services/spending-service";
import { createTransaction } from "@/services/transaction-service";
import { category, createAccount, createUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const base = { destinationAccountId: null, subcategoryId: null, paymentMethod: "TRANSFER" as const, notes: null, isExtraordinary: false, goalId: null, installmentMonths: null, force: true };
const rule = { subcategoryId: null, destinationAccountId: null, paymentMethod: "TRANSFER" as const, endDate: null, autoCreate: false, isActive: true };

describe("dinero libre hasta la próxima nómina", () => {
  it("resta los pagos que salen antes de la nómina y excluye ahorro, crédito y transferencias propias", async () => {
    const u = await createUser("libre@test.mx");
    const bank = await createAccount(u.id, "Nómina", "CHECKING", "10000");
    const cash = await createAccount(u.id, "Efectivo", "CASH", "500");
    const savings = await createAccount(u.id, "Ahorro", "SAVINGS", "20000");
    const card = await createAccount(u.id, "Tarjeta", "CREDIT_CARD", "0");
    const salary = await category(u.id, "Salario");
    const housing = await category(u.id, "Vivienda");
    const subs = await category(u.id, "Suscripciones");
    await createGoal(u.id, { name: "Viaje", kind: "TRAVEL", targetAmount: "10000", startDate: "2026-01-01", targetDate: "2027-06-01", priority: "MEDIUM", monthlyContribution: "1000", accountId: savings.id, color: "#1F6F5C", status: "ACTIVE" });

    await createRecurring(u.id, { ...rule, description: "Nómina", amount: "15000", type: "INCOME", categoryId: salary.id, accountId: bank.id, frequency: "SEMIMONTHLY", startDate: "2026-01-15" });
    // Antes de la nómina del 31: renta (sale del banco) y Netflix (a la tarjeta: no cuenta aparte).
    await createRecurring(u.id, { ...rule, description: "Renta", amount: "3000", type: "EXPENSE", categoryId: housing.id, accountId: bank.id, frequency: "MONTHLY", startDate: "2026-01-25" });
    await createRecurring(u.id, { ...rule, description: "Netflix", amount: "299", type: "EXPENSE", categoryId: subs.id, accountId: card.id, frequency: "MONTHLY", startDate: "2026-01-24" });
    // Retiro de cajero programado: entre cuentas de uso diario, no es compromiso.
    await createRecurring(u.id, { ...rule, description: "Retiro", amount: "1000", type: "TRANSFER", categoryId: null, accountId: bank.id, destinationAccountId: cash.id, frequency: "MONTHLY", startDate: "2026-01-23" });
    // Ahorro programado hacia la cuenta de la meta: sí es compromiso.
    await createRecurring(u.id, { ...rule, description: "Apartar", amount: "500", type: "TRANSFER", categoryId: null, accountId: bank.id, destinationAccountId: savings.id, frequency: "MONTHLY", startDate: "2026-01-28" });
    // Gasto pendiente ya registrado: está en el saldo con pendientes.
    await createTransaction(u.id, { ...base, date: "2026-01-19", description: "Súper", amount: "400", type: "EXPENSE", status: "PENDING", accountId: bank.id, categoryId: housing.id });

    const today = d("2026-01-20");
    const cycle = await currentPayCycle(u.id, today);
    expect(cycle.source).toBe("rule");
    expect(cycle.frequency).toBe("SEMIMONTHLY");
    expect(cycle.lastPayday.toISOString().slice(0, 10)).toBe("2026-01-15");
    expect(cycle.nextPayday.toISOString().slice(0, 10)).toBe("2026-01-31");

    const p = await getSpendingPower(u.id, today);
    expect(p.bankBalance).toBe("10500.00"); // banco + efectivo; el ahorro de la meta queda fuera
    expect(p.available).toBe("10100.00"); // incluye el pendiente de 400
    expect(p.committed).toBe("3500.00"); // renta 3,000 + apartado 500
    expect(p.commitments.map((c) => c.title).sort()).toEqual(["Apartar", "Renta"]);
    expect(p.free).toBe("6600.00");
    expect(p.cycle.daysLeft).toBe(11);
    expect(p.perDay).toBe("600.00");
    expect(p.reserved).toBe("20000.00");
    expect(p.creditAvailable).toBe("50000.00");
    expect(p.cycleSpent).toBe("400.00");

    const insights = await getInsights(u.id, today, p);
    expect(insights.find((i) => i.key === "week")?.text).toContain("$3,000.00");
  });

  it("infiere la nómina de los depósitos cuando no hay regla, y avisa si no alcanza", async () => {
    const u = await createUser("semanal@test.mx");
    const bank = await createAccount(u.id, "Nómina", "CHECKING", "1000");
    const salary = await category(u.id, "Salario");
    const housing = await category(u.id, "Vivienda");
    for (const date of ["2026-01-02", "2026-01-09", "2026-01-16"]) {
      await createTransaction(u.id, { ...base, date, description: "Depósito nómina", amount: "2000", type: "INCOME", status: "CLEARED", accountId: bank.id, categoryId: salary.id });
    }
    await createRecurring(u.id, { ...rule, description: "Renta", amount: "9000", type: "EXPENSE", categoryId: housing.id, accountId: bank.id, frequency: "MONTHLY", startDate: "2026-01-21" });

    const today = d("2026-01-19");
    const p = await getSpendingPower(u.id, today);
    expect(p.cycle.source).toBe("history");
    expect(p.cycle.frequencyLabel).toBe("semanal");
    expect(p.cycle.nextPayday).toBe("2026-01-23");
    expect(p.cycle.expectedAmount).toBe("2000.00");
    expect(p.free).toBe("-2000.00"); // 7,000 − 9,000
    expect(p.perDay).toBe("0.00");
    const insights = await getInsights(u.id, today, p);
    expect(insights[0].key).toBe("liquidity");
    expect(insights[0].tone).toBe("critical");
  });
});
