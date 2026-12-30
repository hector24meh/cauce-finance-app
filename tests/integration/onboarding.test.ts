import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseISODate as d } from "@/lib/dates";
import { refreshNotifications } from "@/services/notification-engine";
import { finishOnboarding, getOnboarding, onboardingSummary, reopenOnboarding, saveOnboardingProgress, setTourStatus } from "@/services/onboarding-service";
import { detectRecurring } from "@/services/recurring-detection-service";
import { createRecurring, materializeRecurring } from "@/services/recurring-service";
import { getSpendingPower } from "@/services/spending-service";
import { createTransaction } from "@/services/transaction-service";
import { category, createAccount, createUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const rule = { subcategoryId: null, destinationAccountId: null, paymentMethod: "TRANSFER" as const, endDate: null, autoCreate: true, isActive: true };
const tx = { destinationAccountId: null, subcategoryId: null, paymentMethod: "TRANSFER" as const, notes: null, isExtraordinary: false, goalId: null, installmentMonths: null, force: true };

describe("asistente de bienvenida", () => {
  it("guarda el avance, lo retoma donde se quedó y no vuelve a mostrarse al terminar", async () => {
    const u = await createUser("nuevo@test.mx");
    const today = d("2027-01-04");
    let s = await getOnboarding(u.id, today);
    expect(s.step).toBe("inicio");
    expect(s.steps).not.toContain("historial"); // sin elegir importar, no hay paso de estados de cuenta

    await saveOnboardingProgress(u.id, "cuentas", { start: "import", statementConsent: true });
    s = await getOnboarding(u.id, today);
    expect(s.step).toBe("cuentas");
    expect(s.steps).toEqual(["inicio", "cuentas", "historial", "ingresos", "pagos", "correo", "resumen"]);
    await saveOnboardingProgress(u.id, "pagos", { noFixedPayments: true });
    expect((await getOnboarding(u.id, today)).data).toEqual({ start: "import", statementConsent: true, noFixedPayments: true });
    await expect(saveOnboardingProgress(u.id, "pagos", { cualquierCosa: 1 } as never)).rejects.toThrow();

    await finishOnboarding(u.id);
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).onboardingCompletedAt).not.toBeNull();
    await reopenOnboarding(u.id);
    const again = await getOnboarding(u.id, today);
    expect(again.completed).toBe(true); // reabrir no lo vuelve obligatorio
    expect(again.step).toBe("inicio");

    await setTourStatus(u.id, "dismissed");
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).tourDismissedAt).not.toBeNull();
    await setTourStatus(u.id, "reset");
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).tourDismissedAt).toBeNull();
  });

  it("resume nómina quincenal con días propios, otras fuentes de ingreso y pagos fijos", async () => {
    const u = await createUser("quincena@test.mx");
    const today = d("2027-01-04");
    const bank = await createAccount(u.id, "Nómina", "CHECKING", "12000");
    const salary = await category(u.id, "Salario");
    const housing = await category(u.id, "Vivienda");
    const transport = await category(u.id, "Transporte");

    let summary = await onboardingSummary(u.id, today);
    expect(summary).toMatchObject({ salary: null, nextPayday: null, monthlyIncome: null, fixedMonthly: null });

    await createRecurring(u.id, { ...rule, description: "Nómina", amount: "9000", type: "INCOME", categoryId: salary.id, accountId: bank.id, frequency: "SEMIMONTHLY", startDate: "2027-01-10", monthDays: [10, 25], incomeKind: "SALARY" });
    await createRecurring(u.id, { ...rule, description: "Comisiones", amount: "1500", type: "INCOME", categoryId: salary.id, accountId: bank.id, frequency: "MONTHLY", startDate: "2027-01-31", monthDays: [31], incomeKind: "COMMISSION", isVariable: true });
    await createRecurring(u.id, { ...rule, description: "Renta", amount: "6000", type: "EXPENSE", categoryId: housing.id, accountId: bank.id, frequency: "MONTHLY", startDate: "2027-01-05", monthDays: [5], reminderDaysBefore: 1 });
    await createRecurring(u.id, { ...rule, description: "Mensualidad del automóvil", amount: "8000", type: "EXPENSE", categoryId: transport.id, accountId: bank.id, frequency: "MONTHLY", startDate: "2027-01-15", monthDays: [15], notes: "Pago mensual del financiamiento de mi automóvil" });

    summary = await onboardingSummary(u.id, today);
    expect(summary.salary).toMatchObject({ frequency: "SEMIMONTHLY", monthDays: [10, 25] });
    expect(summary.nextPayday).toBe("2027-01-10");
    expect(summary.incomeSources).toBe(2);
    expect(summary.monthlyIncome).toBe("19500.00"); // 9,000 × 2 + 1,500
    expect(summary.fixedMonthly).toBe("14000.00");
    expect(summary.fixedCount).toBe(2);
    expect(summary.committed).toBe("6000.00"); // sólo la renta vence antes de la nómina del 10
    expect(summary.savingsCapacity).toBe("5500.00");

    // La nómina llega como PENDIENTE y no se suma a lo disponible hasta confirmarla.
    await materializeRecurring(u.id, d("2027-01-10"));
    const pending = await db.transaction.findFirstOrThrow({ where: { userId: u.id, description: "Nómina" } });
    expect(pending.status).toBe("PENDING");
    const power = await getSpendingPower(u.id, d("2027-01-10"));
    expect(power.unconfirmedIncome).toBe("9000.00");
    expect(power.available).toBe("6000.00"); // 12,000 − renta pendiente 6,000; la nómina aún no cuenta

    // Avisos: nómina próxima y recordatorio propio de la renta (1 día antes).
    await refreshNotifications(u.id, d("2027-02-04")); // renta del 5 (aviso 1 día antes)
    await refreshNotifications(u.id, d("2027-02-08")); // nómina del 10 (anticipación general de 3 días)
    const notes = await db.notification.findMany({ where: { userId: u.id }, select: { type: true, title: true } });
    expect(notes.some((n) => n.type === "UPCOMING_INCOME" && n.title.startsWith("Nómina"))).toBe(true);
    expect(notes.some((n) => n.type === "UPCOMING_PAYMENT" && n.title.includes("Renta"))).toBe(true);
    expect(notes.some((n) => n.title.includes("automóvil"))).toBe(false); // vence el 15: fuera de la anticipación (3 días)
  });

  it("sin pagos fijos el total es cero, no un valor inventado", async () => {
    const u = await createUser("sinpagos@test.mx");
    await createAccount(u.id, "Banco", "CHECKING", "100");
    await saveOnboardingProgress(u.id, "resumen", { start: "scratch", noFixedPayments: true });
    const s = await onboardingSummary(u.id, d("2027-01-04"));
    expect(s.fixedMonthly).toBe("0.00");
    expect(s.monthlyIncome).toBeNull();
    expect(s.statements).toBe(0);
  });
});

describe("detección de ingresos y pagos recurrentes", () => {
  it("sugiere nómina semanal y renta mensual del historial, y omite lo que ya tiene regla", async () => {
    const u = await createUser("detecta@test.mx");
    const bank = await createAccount(u.id, "BBVA", "CHECKING", "0");
    const salary = await category(u.id, "Salario");
    const housing = await category(u.id, "Vivienda");
    const food = await category(u.id, "Alimentación");
    for (const [date, amount] of [["2026-12-04", "7866.20"], ["2026-12-11", "7866.20"], ["2026-12-18", "8012.40"], ["2026-12-26", "7866.20"]]) {
      await createTransaction(u.id, { ...tx, date, description: "PAGO DE NOMINA 0001234567 EMPRESA EJEMPLO", amount, type: "INCOME", status: "CLEARED", accountId: bank.id, categoryId: salary.id });
    }
    for (const date of ["2026-10-05", "2026-11-05", "2026-12-05"]) {
      await createTransaction(u.id, { ...tx, date, description: `SPEI ENVIADO RENTA ${date.slice(5, 7)}`, amount: "6500.00", type: "EXPENSE", status: "CLEARED", accountId: bank.id, categoryId: housing.id });
    }
    // Compras irregulares en el mismo comercio: no son un pago fijo.
    for (const [date, amount] of [["2026-12-01", "350.00"], ["2026-12-03", "1200.00"], ["2026-12-20", "89.00"]]) {
      await createTransaction(u.id, { ...tx, date, description: "OXXO", amount, type: "EXPENSE", status: "CLEARED", accountId: bank.id, categoryId: food.id });
    }

    const found = await detectRecurring(u.id, d("2026-12-30"));
    const payroll = found.find((s) => s.type === "INCOME");
    expect(payroll).toMatchObject({ frequency: "WEEKLY", amount: "7866.20", occurrences: 4, nextDate: "2027-01-02", variable: false }); // 1.8 % de variación: monto fijo
    expect(found.find((s) => s.type === "EXPENSE")).toMatchObject({ frequency: "MONTHLY", amount: "6500.00", nextDate: "2027-01-05" });
    expect(found.some((s) => s.description === "OXXO")).toBe(false);

    await createRecurring(u.id, { ...rule, description: "Pago de nómina", amount: "7866.20", type: "INCOME", categoryId: salary.id, accountId: bank.id, frequency: "WEEKLY", startDate: "2027-01-02" });
    expect((await detectRecurring(u.id, d("2026-12-30"))).some((s) => s.type === "INCOME")).toBe(false);
  });
});
