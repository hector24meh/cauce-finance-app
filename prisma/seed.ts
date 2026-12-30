/**
 * Seed de demostración de Cauce.
 *
 * Genera ~15 meses de historia financiera ficticia pero coherente para un usuario en México con
 * salario de $30,000 MXN mensuales (quincenal). Todos los movimientos pasan por los servicios de la
 * aplicación, de modo que saldos, presupuestos, deudas, estados de cuenta y metas cuadran
 * matemáticamente con las mismas reglas que usa la app.
 *
 * Uso: npm run db:seed   (usuario: demo@cauce.mx / contraseña: DemoCauce2026)
 */
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/crypto";
import { addDays, addMonths, clampedDate, startOfMonth, toISODate, todayInTimeZone } from "@/lib/dates";
import { occurrencesBetween } from "@/lib/finance/recurrence";
import { amortizationSchedule } from "@/lib/finance/amortization";
import { createBudget } from "@/services/budget-service";
import { seedDefaultCategories } from "@/services/category-service";
import { closeStatements } from "@/services/credit-card-service";
import { createDebt } from "@/services/debt-service";
import { addContribution, createGoal } from "@/services/goal-service";
import { seedNotificationPreferences } from "@/services/notification-service";
import { refreshNotifications } from "@/services/notification-engine";
import { createRecurring } from "@/services/recurring-service";
import { createTransaction } from "@/services/transaction-service";
import { registerDebtPayment } from "@/services/debt-service";
import type { TransactionInput } from "@/schemas/transaction";
import "@/services/notification-generators";

const EMAIL = "demo@cauce.mx";
const PASSWORD = "DemoCauce2026";
const TZ = "America/Mexico_City";
const HISTORY_MONTHS = 15;

// PRNG determinista (mulberry32): el seed produce siempre los mismos datos.
let state = 20260101;
function rand() {
  state |= 0;
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (min: number, max: number) => min + rand() * (max - min);
const money = (min: number, max: number) => (Math.round(between(min, max) * 100) / 100).toFixed(2);
const pick = <T,>(items: T[]) => items[Math.floor(rand() * items.length)];

async function main() {
  const today = todayInTimeZone(TZ);
  const start = startOfMonth(addMonths(today, -(HISTORY_MONTHS - 1)));
  console.info(`Seed: ${toISODate(start)} → ${toISODate(today)}`);

  await db.user.deleteMany({ where: { email: EMAIL } });
  const user = await db.user.create({ data: { email: EMAIL, name: "Ana Martínez", passwordHash: await hashPassword(PASSWORD), timezone: TZ, emailVerifiedAt: new Date(), onboardingCompletedAt: new Date(), onboardingStep: "resumen", tourDismissedAt: new Date() } });
  await seedDefaultCategories(user.id);
  await seedNotificationPreferences(user.id);
  const uid = user.id;

  const cats = await db.category.findMany({ where: { userId: uid }, include: { subcategories: true } });
  const cat = (name: string) => cats.find((c) => c.name === name)!;
  const sub = (category: string, name: string) => cat(category).subcategories.find((s) => s.name === name)!.id;

  // ─── Cuentas ───
  const opened = start;
  const mk = (data: { name: string; institution: string; type: "CHECKING" | "SAVINGS" | "CASH" | "CREDIT_CARD" | "INVESTMENT"; initialBalance: string; color: string }) =>
    db.account.create({ data: { userId: uid, openedOn: opened, ...data } });
  const nomina = await mk({ name: "Nómina BBVA", institution: "BBVA México", type: "CHECKING", initialBalance: "18500.00", color: "#1F74B0" });
  const ahorro = await mk({ name: "Ahorro Banorte", institution: "Banorte", type: "SAVINGS", initialBalance: "85000.00", color: "#1F6F5C" });
  const efectivo = await mk({ name: "Efectivo", institution: "Cartera", type: "CASH", initialBalance: "1200.00", color: "#C47F3B" });
  await db.account.create({ data: { userId: uid, openedOn: opened, name: "CETES Directo", institution: "Banco de México", type: "INVESTMENT", initialBalance: "120000.00", color: "#55707F" } });
  const tarjeta = await db.account.create({
    data: {
      userId: uid, name: "Tarjeta Oro Banamex", institution: "Banamex", type: "CREDIT_CARD", initialBalance: "0.00", openedOn: opened, color: "#6A5ACD",
      creditCard: { create: { userId: uid, creditLimit: "60000.00", statementDay: 12, paymentDueDays: 20, annualInterestRate: "44.9", lastFour: "4821" } },
    },
  });

  // ─── Crédito automotriz (contratado poco antes del inicio del historial) ───
  const loanStart = addDays(start, -12);
  const firstLoanPayment = clampedDate(start.getUTCFullYear(), start.getUTCMonth() + 1, 20);
  const car = await createDebt(uid, {
    name: "Crédito automotriz Mazda 3", kind: "AUTO", lender: "BBVA Auto", originalAmount: "180000.00", annualInterestRate: "13.5", termPeriods: 48,
    frequency: "MONTHLY", startDate: toISODate(loanStart), firstPaymentDate: toISODate(firstLoanPayment), paymentAmount: null, paymentAccountId: nomina.id, notes: "Enganche de $95,000 pagado al contratar.",
  });
  const carSchedule = amortizationSchedule({ principal: car.originalAmount, annualRatePct: car.annualInterestRate, frequency: "MONTHLY", periods: 48, payment: car.paymentAmount, firstPaymentDate: car.firstPaymentDate });

  // ─── Metas (el saldo inicial de Ahorro ya estaba apartado para dos de ellas) ───
  const enganche = await createGoal(uid, { name: "Enganche de departamento", kind: "HOME_DOWN_PAYMENT", targetAmount: "350000.00", startDate: toISODate(start), targetDate: toISODate(addMonths(start, 60)), priority: "HIGH", monthlyContribution: "2000.00", accountId: ahorro.id, color: "#1F6F5C", status: "ACTIVE" });
  const emergencia = await createGoal(uid, { name: "Fondo de emergencia", kind: "EMERGENCY_FUND", targetAmount: "90000.00", startDate: toISODate(start), targetDate: toISODate(addMonths(start, 30)), priority: "HIGH", monthlyContribution: "500.00", accountId: ahorro.id, color: "#1F74B0", status: "ACTIVE" });
  const viaje = await createGoal(uid, { name: "Viaje a Japón", kind: "TRAVEL", targetAmount: "60000.00", startDate: toISODate(addMonths(start, 2)), targetDate: toISODate(addMonths(start, 22)), priority: "MEDIUM", monthlyContribution: "1500.00", accountId: ahorro.id, color: "#C8679A", status: "ACTIVE" });
  await addContribution(uid, { goalId: enganche.id, date: toISODate(start), amount: "45000.00", mode: "manual", direction: "deposit", fromAccountId: null, notes: "Ahorro previo asignado" });
  await addContribution(uid, { goalId: emergencia.id, date: toISODate(start), amount: "40000.00", mode: "manual", direction: "deposit", fromAccountId: null, notes: "Ahorro previo asignado" });

  // ─── Reglas recurrentes (se usan para generar el historial y para proyectar) ───
  const rule = (input: Parameters<typeof createRecurring>[1]) => createRecurring(uid, input);
  const r = {
    salary: await rule({ description: "Nómina quincenal", amount: "15000.00", type: "INCOME", categoryId: cat("Salario").id, subcategoryId: sub("Salario", "Nómina"), accountId: nomina.id, destinationAccountId: null, paymentMethod: "TRANSFER", frequency: "SEMIMONTHLY", startDate: toISODate(clampedDate(start.getUTCFullYear(), start.getUTCMonth() + 1, 15)), endDate: null, autoCreate: true, isActive: true }),
    rent: await rule({ description: "Renta departamento", amount: "7000.00", type: "EXPENSE", categoryId: cat("Vivienda").id, subcategoryId: sub("Vivienda", "Renta"), accountId: nomina.id, destinationAccountId: null, paymentMethod: "TRANSFER", frequency: "MONTHLY", startDate: toISODate(start), endDate: null, autoCreate: true, isActive: true }),
    internet: await rule({ description: "Telmex Infinitum", amount: "499.00", type: "EXPENSE", categoryId: cat("Servicios").id, subcategoryId: sub("Servicios", "Internet"), accountId: nomina.id, destinationAccountId: null, paymentMethod: "DIRECT_DEBIT", frequency: "MONTHLY", startDate: toISODate(addDays(start, 6)), endDate: null, autoCreate: true, isActive: true }),
    phone: await rule({ description: "Telcel plan", amount: "349.00", type: "EXPENSE", categoryId: cat("Servicios").id, subcategoryId: sub("Servicios", "Teléfono"), accountId: tarjeta.id, destinationAccountId: null, paymentMethod: "CREDIT_CARD", frequency: "MONTHLY", startDate: toISODate(addDays(start, 9)), endDate: null, autoCreate: true, isActive: true }),
    netflix: await rule({ description: "Netflix", amount: "299.00", type: "EXPENSE", categoryId: cat("Suscripciones").id, subcategoryId: sub("Suscripciones", "Streaming"), accountId: tarjeta.id, destinationAccountId: null, paymentMethod: "CREDIT_CARD", frequency: "MONTHLY", startDate: toISODate(addDays(start, 3)), endDate: null, autoCreate: true, isActive: true }),
    spotify: await rule({ description: "Spotify", amount: "129.00", type: "EXPENSE", categoryId: cat("Suscripciones").id, subcategoryId: sub("Suscripciones", "Música"), accountId: tarjeta.id, destinationAccountId: null, paymentMethod: "CREDIT_CARD", frequency: "MONTHLY", startDate: toISODate(addDays(start, 17)), endDate: null, autoCreate: true, isActive: true }),
    icloud: await rule({ description: "iCloud+ 200 GB", amount: "49.00", type: "EXPENSE", categoryId: cat("Suscripciones").id, subcategoryId: sub("Suscripciones", "Software"), accountId: tarjeta.id, destinationAccountId: null, paymentMethod: "CREDIT_CARD", frequency: "MONTHLY", startDate: toISODate(addDays(start, 21)), endDate: null, autoCreate: true, isActive: true }),
    gym: await rule({ description: "Smart Fit", amount: "549.00", type: "EXPENSE", categoryId: cat("Salud").id, subcategoryId: sub("Salud", "Gimnasio"), accountId: tarjeta.id, destinationAccountId: null, paymentMethod: "CREDIT_CARD", frequency: "MONTHLY", startDate: toISODate(addDays(start, 1)), endDate: null, autoCreate: true, isActive: true }),
    pet: await rule({ description: "Croquetas Mía (Petco)", amount: "620.00", type: "EXPENSE", categoryId: cat("Mascotas").id, subcategoryId: sub("Mascotas", "Alimento"), accountId: tarjeta.id, destinationAccountId: null, paymentMethod: "CREDIT_CARD", frequency: "MONTHLY", startDate: toISODate(addDays(start, 4)), endDate: null, autoCreate: true, isActive: true }),
    cash: await rule({ description: "Retiro cajero", amount: "1000.00", type: "TRANSFER", categoryId: null, subcategoryId: null, accountId: nomina.id, destinationAccountId: efectivo.id, paymentMethod: "OTHER", frequency: "MONTHLY", startDate: toISODate(addDays(start, 1)), endDate: null, autoCreate: true, isActive: true }),
  };

  const tx = (input: Partial<TransactionInput> & Pick<TransactionInput, "date" | "description" | "amount" | "type" | "accountId">, links: { recurringTransactionId?: string } = {}) =>
    createTransaction(uid, {
      status: "CLEARED", destinationAccountId: null, categoryId: null, subcategoryId: null, paymentMethod: "OTHER", notes: null,
      isExtraordinary: false, goalId: null, installmentMonths: null, force: true, ...input,
    }, links);
  const expense = (date: Date, description: string, amount: string, category: string, subcategory: string | null, accountId: string, extra: Partial<TransactionInput> = {}) =>
    tx({ date: toISODate(date), description, amount, type: "EXPENSE", accountId, categoryId: cat(category).id, subcategoryId: subcategory ? sub(category, subcategory) : null, paymentMethod: accountId === tarjeta.id ? "CREDIT_CARD" : accountId === efectivo.id ? "CASH" : "DEBIT_CARD", ...extra });

  const goalTransfer = (date: Date, goalId: string, name: string, amount: string) =>
    tx({ date: toISODate(date), description: `Aportación: ${name}`, amount, type: "GOAL_CONTRIBUTION", accountId: nomina.id, destinationAccountId: ahorro.id, goalId, paymentMethod: "TRANSFER" });

  const ruleRecurring = Object.values(r);

  // ─── Eventos puntuales (se ejecutan en su fecha dentro del recorrido para que los cortes los incluyan) ───
  const at = (monthsFromStart: number, day: number) => toISODate(clampedDate(start.getUTCFullYear(), start.getUTCMonth() + 1 + monthsFromStart, day));
  const events = new Map<string, (() => Promise<unknown>)[]>();
  const on = (iso: string, fn: () => Promise<unknown>) => events.set(iso, [...(events.get(iso) ?? []), fn]);
  const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
  on(at(0, 5), () => expense(d(at(0, 5)), "Seguro de auto Qualitas (anual)", "9600.00", "Seguros", "Auto", tarjeta.id, { installmentMonths: 12 }));
  on(at(12, 5), () => expense(d(at(12, 5)), "Seguro de auto Qualitas (anual)", "10200.00", "Seguros", "Auto", tarjeta.id, { installmentMonths: 12 }));
  on(at(5, 19), () => expense(d(at(5, 19)), "Laptop Lenovo ThinkPad", "18000.00", "Compras", "Electrónica", tarjeta.id, { installmentMonths: 12 }));
  on(at(3, 2), () => expense(d(at(3, 2)), "Curso en línea de análisis de datos", "2400.00", "Educación", "Cursos", tarjeta.id));
  on(at(7, 14), () => tx({ date: at(7, 14), description: "Proyecto freelance — dashboard para PyME", amount: "8500.00", type: "INCOME", accountId: nomina.id, categoryId: cat("Ingresos independientes").id, subcategoryId: sub("Ingresos independientes", "Proyectos"), isExtraordinary: true, paymentMethod: "TRANSFER" }));
  on(at(10, 6), () => expense(d(at(10, 6)), "Taller mecánico — reparación de suspensión", "7800.00", "Transporte", "Mantenimiento auto", tarjeta.id, { notes: "Gasto atípico" }));
  on(at(9, 3), () => expense(d(at(9, 3)), "Veterinario — vacunas y consulta", "1450.00", "Mascotas", "Veterinario", tarjeta.id));
  on(at(8, 9), () => expense(d(at(8, 9)), "Liverpool — chamarra", "2899.00", "Compras", "Ropa", tarjeta.id));
  on(at(8, 13), () => tx({ date: at(8, 13), description: "Devolución Liverpool — chamarra", amount: "2899.00", type: "REFUND", accountId: tarjeta.id, categoryId: cat("Compras").id, subcategoryId: sub("Compras", "Ropa"), paymentMethod: "CREDIT_CARD" }));
  on(at(6, 28), () => tx({ date: at(6, 28), description: "Ajuste: conciliación de efectivo", amount: "-85.50", type: "ADJUSTMENT", accountId: efectivo.id }));
  on(at(11, 18), () => tx({ date: at(11, 18), description: "Rendimiento CETES (reinversión)", amount: "3150.00", type: "INCOME", accountId: nomina.id, categoryId: cat("Rendimientos").id, subcategoryId: sub("Rendimientos", "Intereses"), paymentMethod: "TRANSFER" }));
  let loanIndex = 0;
  const groceries = ["Walmart Supercenter", "Soriana Híper", "La Comer", "Chedraui", "Costco"];
  const restaurants = ["Taquería El Califa", "Sushi Itto", "Starbucks", "El Bajío", "Pizzería Lucca", "Café Punta del Cielo"];
  const fuel = ["Gasolinera Pemex", "BP Gasolinera", "Shell"];

  // ─── Recorrido día a día ───
  for (let date = start; date <= today; date = addDays(date, 1)) {
    const day = date.getUTCDate();
    const month = date.getUTCMonth() + 1;
    const iso = toISODate(date);

    // Recurrentes: se registran ligados a su regla (confirmados en el pasado).
    for (const rr of ruleRecurring) {
      if (occurrencesBetween(rr, date, date).length === 0) continue;
      await tx({ date: iso, description: rr.description, amount: rr.amount.toFixed(2), type: rr.type as TransactionInput["type"], accountId: rr.accountId, destinationAccountId: rr.destinationAccountId, categoryId: rr.categoryId, subcategoryId: rr.subcategoryId, paymentMethod: rr.paymentMethod }, { recurringTransactionId: rr.id });
    }

    for (const fn of events.get(iso) ?? []) await fn();

    // Aguinaldo (extraordinario) el 15 de diciembre.
    if (month === 12 && day === 15) {
      await tx({ date: iso, description: `Aguinaldo ${date.getUTCFullYear()}`, amount: "15000.00", type: "INCOME", accountId: nomina.id, categoryId: cat("Salario").id, subcategoryId: sub("Salario", "Aguinaldo"), isExtraordinary: true, paymentMethod: "TRANSFER" });
    }

    // Aportaciones a metas el día 16.
    if (day === 16) {
      await goalTransfer(date, enganche.id, "Enganche de departamento", month === 12 ? "6000.00" : "2000.00");
      await goalTransfer(date, emergencia.id, "Fondo de emergencia", "500.00");
      if (date >= addMonths(start, 2)) await goalTransfer(date, viaje.id, "Viaje a Japón", month === 12 ? "4000.00" : "1000.00");
    }

    // Pago del crédito automotriz el día 20 (capital e intereses separados).
    const loanRow = carSchedule.rows[loanIndex];
    if (loanRow && toISODate(loanRow.date) === iso) {
      await registerDebtPayment(uid, { debtId: car.id, date: iso, amount: loanRow.payment.toFixed(2), fromAccountId: nomina.id, isExtra: false, principal: null, interest: null, notes: null });
      loanIndex++;
    }

    // Servicios bimestrales (CFE) y gas mensual.
    if (day === 8 && month % 2 === 0) await expense(date, "CFE recibo bimestral", money(month >= 4 && month <= 8 ? 780 : 420, month >= 4 && month <= 8 ? 1150 : 610), "Servicios", "Luz", nomina.id);
    if (day === 11) await expense(date, "Gas Natural Naturgy", money(310, 480), "Servicios", "Gas", nomina.id);
    if (day === 23 && month % 2 === 1) await expense(date, "SACMEX agua", money(180, 260), "Servicios", "Agua", nomina.id);

    // Supermercado semanal (sábados) y mercado en efectivo.
    const weekday = date.getUTCDay();
    if (weekday === 6) await expense(date, pick(groceries), money(month === 12 ? 900 : 620, month === 12 ? 1300 : 900), "Alimentación", "Supermercado", tarjeta.id);
    if (weekday === 0 && rand() < 0.55) await expense(date, "Tianguis dominical", money(140, 320), "Alimentación", "Supermercado", efectivo.id);

    // Restaurantes y comida a domicilio.
    if (rand() < (month === 12 ? 0.14 : 0.075)) await expense(date, pick(restaurants), money(140, 700), "Alimentación", "Restaurantes", tarjeta.id);
    if (rand() < 0.045) await expense(date, pick(["Rappi", "Uber Eats", "DiDi Food"]), money(170, 380), "Alimentación", "Comida a domicilio", tarjeta.id);

    // Transporte.
    if (weekday === 3) await expense(date, pick(fuel), money(500, 720), "Transporte", "Gasolina", tarjeta.id);
    if (rand() < 0.035) await expense(date, "Uber", money(95, 220), "Transporte", "Transporte público", tarjeta.id);
    if (rand() < 0.05) await expense(date, "Estacionamiento", money(30, 90), "Transporte", "Estacionamiento", efectivo.id);

    // Entretenimiento, compras, salud (variables).
    if (rand() < 0.03) await expense(date, pick(["Cinépolis", "Ticketmaster", "Boliche", "Museo"]), money(160, 800), "Entretenimiento", pick(["Salidas", "Eventos"]), tarjeta.id);
    if (rand() < 0.022) await expense(date, pick(["Liverpool", "Amazon México", "Mercado Libre", "Zara", "Home Depot"]), money(300, 1500), "Compras", pick(["Ropa", "Hogar", "Electrónica"]), tarjeta.id);
    if (rand() < 0.018) await expense(date, pick(["Farmacias del Ahorro", "Consulta médica general"]), money(180, 900), "Salud", pick(["Medicamentos", "Consultas"]), tarjeta.id);
    if (rand() < 0.03) await expense(date, pick(["Propinas", "Lavandería", "Papelería"]), money(60, 220), "Otros", null, efectivo.id);

    // Cierre de estado de cuenta de la tarjeta (corte día 12) y pago total el día 24.
    if (day === 24) {
      await closeStatements(uid, date);
      const card = await db.creditCard.findFirstOrThrow({ where: { accountId: tarjeta.id }, include: { statements: { orderBy: { periodEnd: "desc" }, take: 1 } } });
      const st = card.statements[0];
      if (st && st.noInterestPayment.greaterThan(0)) {
        const alreadyPaid = await db.transaction.aggregate({ where: { userId: uid, destinationAccountId: tarjeta.id, date: { gt: st.periodEnd, lte: date } }, _sum: { amount: true } });
        const due = st.noInterestPayment.minus(alreadyPaid._sum.amount ?? 0);
        if (due.greaterThan(0)) await tx({ date: iso, description: "Pago Tarjeta Oro Banamex", amount: due.toFixed(2), type: "CARD_PAYMENT", accountId: nomina.id, destinationAccountId: tarjeta.id, paymentMethod: "TRANSFER" });
      }
    }
  }

  // Movimientos pendientes de los últimos días (aún no reflejados en el banco).
  await expense(addDays(today, -1), "Amazon México — audífonos", "1299.00", "Compras", "Electrónica", tarjeta.id, { status: "PENDING" });
  await expense(today, "Cena de fin de año (anticipo)", "1800.00", "Entretenimiento", "Salidas", tarjeta.id, { status: "PENDING" });

  // Las reglas quedan "materializadas" hasta hoy para que no se regeneren ocurrencias pasadas.
  await db.recurringTransaction.updateMany({ where: { userId: uid }, data: { lastGeneratedOn: today } });

  // ─── Presupuestos mensuales ───
  const items = [
    ["Vivienda", "7200"], ["Alimentación", "5200"], ["Transporte", "3000"], ["Servicios", "1500"], ["Suscripciones", "500"],
    ["Salud", "800"], ["Entretenimiento", "700"], ["Compras", "1000"], ["Mascotas", "700"], ["Seguros", "900"], ["Intereses y comisiones", "2000"],
  ] as const;
  for (let m = 0; m < HISTORY_MONTHS + 1; m++) {
    const d = addMonths(start, m);
    await createBudget(uid, {
      name: "Presupuesto mensual", period: "MONTHLY", year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, totalLimit: null, alertThreshold: 85,
      items: items.map(([name, limit]) => ({ categoryId: cat(name).id, limit: m >= 12 && name === "Alimentación" ? "5500" : limit })),
    });
  }
  await createBudget(uid, { name: `Presupuesto anual ${today.getUTCFullYear()}`, period: "ANNUAL", year: today.getUTCFullYear(), month: 0, totalLimit: "300000", alertThreshold: 85, items: [{ categoryId: cat("Educación").id, limit: "6000" }, { categoryId: cat("Entretenimiento").id, limit: "15000" }] });

  await closeStatements(uid, today);
  await refreshNotifications(uid, today);

  const counts = await db.transaction.groupBy({ by: ["type"], where: { userId: uid }, _count: true });
  console.info("Movimientos por tipo:", Object.fromEntries(counts.map((c) => [c.type, c._count])));
  console.info(`Listo. Inicia sesión con ${EMAIL} / ${PASSWORD}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
