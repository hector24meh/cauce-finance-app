import "server-only";
import { db } from "@/lib/db";
import { addDays, addMonths, monthKey, startOfMonth, toISODate } from "@/lib/dates";
import { Decimal, ZERO } from "@/lib/money";
import { listCreditCards } from "@/services/credit-card-service";
import { listDebts } from "@/services/debt-service";
import { upcomingRecurring } from "@/services/recurring-service";

export type ObligationKind = "card" | "loan" | "recurring";

export interface Obligation {
  key: string;
  kind: ObligationKind;
  date: Date;
  title: string;
  detail: string;
  amount: Decimal;
  href: string;
  /** Pago mínimo (sólo tarjetas). */
  minimum?: Decimal;
  /** Cuenta de la que sale el dinero (null = no se sabe, p. ej. pago de tarjeta sin cuenta fija). */
  fromAccountId: string | null;
  /** Para transferencias programadas: cuenta destino. */
  toAccountId?: string | null;
}

/**
 * Próximos pagos y obligaciones en [hoy, hoy + días]. Fuentes:
 *  - Tarjetas: lo que falta para el pago sin intereses del último corte (incluye MSI del periodo).
 *  - Préstamos: siguiente(s) pago(s) del calendario vigente.
 *  - Recurrentes: gastos programados. Los pagos de tarjeta recurrentes se omiten porque ya
 *    están representados por el estado de cuenta (evita doble conteo).
 */
export async function upcomingObligations(userId: string, today: Date, days = 30): Promise<Obligation[]> {
  const until = addDays(today, days);
  const [cards, debts, recurring, accounts] = await Promise.all([
    listCreditCards(userId, today),
    listDebts(userId, today),
    upcomingRecurring(userId, today, until),
    db.account.findMany({ where: { userId }, select: { id: true, type: true } }),
  ]);
  const typeOf = new Map(accounts.map((a) => [a.id, a.type]));
  // Mover dinero entre cuentas de uso diario (p. ej. retirar del cajero) no es un compromiso.
  const isEveryday = (id: string | null) => !!id && ["CHECKING", "CASH", "DIGITAL"].includes(typeOf.get(id) ?? "");
  const out: Obligation[] = [];
  for (const c of cards) {
    const s = c.latestStatement;
    if (s && s.remainingNoInterest.greaterThan(0) && s.dueDate >= addDays(today, -7) && s.dueDate <= until) {
      out.push({ key: `card:${s.id}`, kind: "card", date: s.dueDate, title: `Pago de ${c.name}`, detail: s.dueDate < today ? "Vencido" : "Pago para no generar intereses", amount: s.remainingNoInterest, minimum: s.minimumPayment, href: "/tarjetas", fromAccountId: null });
    }
  }
  for (const d of debts) {
    if (!d.remaining) continue;
    for (const row of d.remaining.rows) {
      if (row.date > until) break;
      if (row.date < addDays(today, -7)) continue;
      out.push({ key: `loan:${d.id}:${row.period}`, kind: "loan", date: row.date, title: d.name, detail: `Capital ${row.principal.toFixed(2)} · interés ${row.interest.toFixed(2)}`, amount: row.payment, href: `/deudas/${d.id}`, fromAccountId: d.paymentAccountId });
    }
  }
  for (const r of recurring) {
    if (r.type === "INCOME" || r.type === "CARD_PAYMENT" || r.type === "REFUND" || r.type === "ADJUSTMENT") continue;
    const isTransfer = r.type === "TRANSFER" || r.type === "GOAL_CONTRIBUTION";
    if (isTransfer && isEveryday(r.accountId) && isEveryday(r.destinationAccountId)) continue;
    const viaCard = typeOf.get(r.accountId) === "CREDIT_CARD";
    out.push({
      key: `rec:${r.ruleId}:${r.date.toISOString()}`,
      kind: "recurring",
      date: r.date,
      title: r.description,
      detail: isTransfer ? "Ahorro programado" : viaCard ? "Cargo recurrente a tarjeta" : "Pago recurrente",
      amount: r.amount,
      href: "/transacciones/recurrentes",
      fromAccountId: r.accountId,
      toAccountId: r.destinationAccountId,
    });
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime());
}

/** Pagos de préstamos programados por mes (próximos `months` meses). */
export async function futureLoanPaymentsByMonth(userId: string, today: Date, months = 12) {
  const debts = await listDebts(userId, today);
  const end = addMonths(startOfMonth(today), months);
  const map = new Map<string, Decimal>();
  for (const d of debts) {
    for (const row of d.remaining?.rows ?? []) {
      if (row.date >= end) break;
      if (row.date < today) continue;
      map.set(monthKey(row.date), (map.get(monthKey(row.date)) ?? ZERO).plus(row.payment));
    }
  }
  return map;
}

export interface CalendarEntry {
  key: string;
  date: string;
  title: string;
  detail: string;
  amount: string;
  direction: "in" | "out";
  href: string;
  estimated: boolean;
}

/**
 * Calendario financiero: ingresos esperados (reglas recurrentes de ingreso) y pagos (tarjetas,
 * préstamos y pagos fijos) de los próximos `days` días, en orden de fecha.
 */
export async function financialCalendar(userId: string, today: Date, days = 45): Promise<CalendarEntry[]> {
  const until = addDays(today, days);
  const [obligations, recurring] = await Promise.all([upcomingObligations(userId, today, days), upcomingRecurring(userId, today, until)]);
  const out: CalendarEntry[] = obligations.map((o) => ({
    key: o.key,
    date: toISODate(o.date),
    title: o.title,
    detail: o.detail,
    amount: o.amount.toFixed(2),
    direction: "out",
    href: o.href,
    estimated: false,
  }));
  for (const r of recurring.filter((x) => x.type === "INCOME")) {
    out.push({ key: `inc:${r.ruleId}:${toISODate(r.date)}`, date: toISODate(r.date), title: r.description, detail: r.isVariable ? "Ingreso esperado · monto estimado" : "Ingreso esperado", amount: r.amount.toFixed(2), direction: "in", href: "/transacciones/recurrentes", estimated: r.isVariable });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.direction === b.direction ? 0 : a.direction === "in" ? -1 : 1));
}
