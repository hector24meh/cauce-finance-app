import "server-only";
import { db } from "@/lib/db";
import { addDays, monthKey, toISODate } from "@/lib/dates";
import { formatDate, formatMoney } from "@/lib/format";
import { logger } from "@/lib/logger";
import { currentMonthBudgetStatus } from "@/services/budget-service";
import { createNotification } from "@/services/notification-service";
import { upcomingRecurring } from "@/services/recurring-service";

type Generator = (ctx: { userId: string; today: Date; lead: (type: string) => number }) => Promise<void>;

/** Próximos pagos recurrentes (gastos y pagos de tarjeta programados). */
const upcomingPayments: Generator = async ({ userId, today, lead }) => {
  const days = lead("UPCOMING_PAYMENT");
  const incomeDays = lead("UPCOMING_INCOME");
  // Cada pago fijo puede tener su propia anticipación (0 = sin recordatorio).
  const items = await upcomingRecurring(userId, today, addDays(today, Math.max(days, incomeDays, 31)));
  for (const o of items.filter((i) => i.type === "INCOME")) {
    if (o.date > addDays(today, incomeDays)) continue;
    await createNotification(userId, {
      type: "UPCOMING_INCOME",
      severity: "INFO",
      title: `${o.description} ${o.date.getTime() === today.getTime() ? "hoy" : `el ${formatDate(o.date)}`}`,
      body: `Esperas ${formatMoney(o.amount, { code: true })}${o.isVariable ? " (monto estimado)" : ""}. Se registrará como pendiente hasta que confirmes que llegó.`,
      href: "/transacciones?status=PENDING",
      dedupeKey: `income:${o.ruleId}:${toISODate(o.date)}`,
    });
  }
  for (const o of items.filter((i) => i.type !== "INCOME")) {
    const ruleDays = o.reminderDaysBefore ?? days;
    if (ruleDays <= 0 || o.date > addDays(today, ruleDays)) continue;
    await createNotification(userId, {
      type: "UPCOMING_PAYMENT",
      severity: "INFO",
      title: `Próximo pago: ${o.description}`,
      body: `${formatMoney(o.amount, { code: true })} el ${formatDate(o.date)}.`,
      href: "/transacciones/recurrentes",
      dedupeKey: `upcoming:${o.ruleId}:${toISODate(o.date)}`,
    });
  }
};

/** Presupuesto del mes: cerca del umbral o excedido (por partida y global). */
const budgets: Generator = async ({ userId, today }) => {
  const status = await currentMonthBudgetStatus(userId, today.getUTCFullYear(), today.getUTCMonth() + 1, today);
  if (!status) return;
  const period = monthKey(today);
  for (const i of status.items) {
    if (i.status === "ok") continue;
    const over = i.status === "over";
    await createNotification(userId, {
      type: over ? "BUDGET_EXCEEDED" : "BUDGET_THRESHOLD",
      severity: over ? "CRITICAL" : "WARNING",
      title: over ? `Presupuesto excedido: ${i.category.name}` : `${i.category.name} cerca del límite`,
      body: `Llevas ${formatMoney(i.spent)} de ${formatMoney(i.limit)} (${i.usedPct.toFixed(0)} %).`,
      href: "/presupuestos",
      dedupeKey: `budget:${i.status}:${i.category.id}:${period}`,
    });
  }
};

const GENERATORS: Generator[] = [upcomingPayments, budgets];

/** Registro de generadores adicionales de otros módulos (tarjetas, deudas, analítica). */
export function registerNotificationGenerator(g: Generator) {
  if (!GENERATORS.includes(g)) GENERATORS.push(g);
}

export async function refreshNotifications(userId: string, today: Date): Promise<void> {
  const prefs = await db.notificationPreference.findMany({ where: { userId } });
  const leadByType = new Map(prefs.map((p) => [p.type as string, p.leadDays]));
  const lead = (type: string) => leadByType.get(type) ?? 3;
  for (const g of GENERATORS) {
    try {
      await g({ userId, today, lead });
    } catch (error) {
      logger.error("notifications.generator_failed", { error });
    }
  }
}

export type NotificationGenerator = Generator;
