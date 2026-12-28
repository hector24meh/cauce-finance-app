import "server-only";
import { db } from "@/lib/db";
import { addDays, diffDays, parseISODate, toISODate } from "@/lib/dates";
import { detectOutliers } from "@/lib/finance/analytics";
import { forecastCashflow, SCENARIO_PRESETS } from "@/lib/finance/forecast";
import type { RecurrenceFrequency } from "@/lib/finance/recurrence";
import { forecastInputs } from "@/services/cashflow-service";
import { formatDate, formatMoney } from "@/lib/format";
import { listCreditCards } from "@/services/credit-card-service";
import { listDebts } from "@/services/debt-service";
import { registerNotificationGenerator } from "@/services/notification-engine";
import { createNotification } from "@/services/notification-service";

/**
 * Generadores de avisos de los módulos de crédito y analítica. Se registran al importar este
 * módulo (lo hace el servicio de mantenimiento).
 */

registerNotificationGenerator(async ({ userId, today, lead }) => {
  const days = lead("CARD_DUE");
  for (const card of await listCreditCards(userId, today)) {
    const s = card.latestStatement;
    if (!s || s.remainingNoInterest.lte(0)) continue;
    const left = diffDays(today, s.dueDate);
    if (left < 0) {
      await createNotification(userId, {
        type: "CARD_DUE", severity: "CRITICAL",
        title: `Pago vencido: ${card.name}`,
        body: `La fecha límite fue el ${formatDate(s.dueDate)}. Faltan ${formatMoney(s.remainingNoInterest)} para no generar intereses.`,
        href: "/tarjetas", dedupeKey: `card-overdue:${s.id}`,
      });
    } else if (left <= days) {
      await createNotification(userId, {
        type: "CARD_DUE", severity: "WARNING",
        title: `${card.name} vence ${left === 0 ? "hoy" : `en ${left} día(s)`}`,
        body: `Paga ${formatMoney(s.remainingNoInterest)} para no generar intereses (mínimo ${formatMoney(s.minimumPayment)}).`,
        href: "/tarjetas", dedupeKey: `card-due:${s.id}`,
      });
    }
  }
});

registerNotificationGenerator(async ({ userId, today, lead }) => {
  const days = lead("LOAN_PAYMENT");
  for (const d of await listDebts(userId, today)) {
    if (!d.nextPaymentDate || d.status !== "ACTIVE") continue;
    if (d.nextPaymentDate > addDays(today, days)) continue;
    const overdue = d.nextPaymentDate < today;
    await createNotification(userId, {
      type: "LOAN_PAYMENT", severity: overdue ? "CRITICAL" : "INFO",
      title: overdue ? `Pago atrasado: ${d.name}` : `Próximo pago: ${d.name}`,
      body: `${formatMoney(d.paymentAmount, { code: true })} ${overdue ? "debió pagarse" : "vence"} el ${formatDate(d.nextPaymentDate)}.`,
      href: `/deudas/${d.id}`, dedupeKey: `loan:${d.id}:${toISODate(d.nextPaymentDate)}`,
    });
  }
});

/** Gastos atípicos de los últimos 7 días (misma regla explicable que la página de análisis). */
registerNotificationGenerator(async ({ userId, today }) => {
  const since = addDays(today, -365);
  const txs = await db.transaction.findMany({
    where: { userId, type: "EXPENSE", status: "CLEARED", debtPaymentId: null, date: { gte: since, lte: today } },
    select: { id: true, date: true, description: true, amount: true, categoryId: true, category: { select: { name: true } } },
  });
  const recent = addDays(today, -7);
  const outliers = detectOutliers(txs.map((t) => ({ ...t, categoryName: t.category?.name ?? null }))).filter((o) => o.date >= recent);
  for (const o of outliers) {
    await createNotification(userId, {
      type: "UNUSUAL_EXPENSE", severity: "WARNING",
      title: `Gasto inusual: ${o.description}`,
      body: `${formatMoney(o.amount)} el ${formatDate(o.date)}; ${o.reason}.`,
      href: "/analisis", dedupeKey: `outlier:${o.id}`,
    });
  }
});

/** Saldo líquido negativo proyectado en el escenario base dentro del horizonte de aviso. */
registerNotificationGenerator(async ({ userId, today, lead }) => {
  const inputs = await forecastInputs(userId, today);
  const horizon = Math.max(lead("LOW_BALANCE_PROJECTED"), 30);
  const r = forecastCashflow({
    start: today,
    horizonDays: horizon,
    startingBalance: inputs.startingBalance,
    recurring: inputs.recurring.map((x) => ({ ...x, frequency: x.frequency as RecurrenceFrequency, startDate: parseISODate(x.startDate), endDate: x.endDate ? parseISODate(x.endDate) : null })),
    variableMonthlyIncome: inputs.variableMonthlyIncome,
    variableMonthlyExpense: inputs.variableMonthlyExpense,
    events: inputs.events.map((e) => ({ ...e, date: parseISODate(e.date) })),
    assumptions: SCENARIO_PRESETS.base,
  });
  if (!r.firstNegativeDate) return;
  await createNotification(userId, {
    type: "LOW_BALANCE_PROJECTED", severity: "CRITICAL",
    title: "Saldo insuficiente proyectado",
    body: `Con tus pagos programados, tu liquidez sería negativa a partir del ${formatDate(r.firstNegativeDate)} (mínimo ${formatMoney(r.minBalance)}).`,
    href: "/flujo", dedupeKey: `low-balance:${r.firstNegativeDate.slice(0, 7)}`,
  });
});
