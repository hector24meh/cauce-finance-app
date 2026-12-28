import "server-only";
import { addDays, addMonths, monthKey, startOfMonth } from "@/lib/dates";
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
  const [cards, debts, recurring] = await Promise.all([listCreditCards(userId, today), listDebts(userId, today), upcomingRecurring(userId, today, until)]);
  const out: Obligation[] = [];
  for (const c of cards) {
    const s = c.latestStatement;
    if (s && s.remainingNoInterest.greaterThan(0) && s.dueDate >= addDays(today, -7) && s.dueDate <= until) {
      out.push({ key: `card:${s.id}`, kind: "card", date: s.dueDate, title: `Pago de ${c.name}`, detail: s.dueDate < today ? "Vencido" : "Pago para no generar intereses", amount: s.remainingNoInterest, minimum: s.minimumPayment, href: "/tarjetas" });
    }
  }
  for (const d of debts) {
    if (!d.remaining) continue;
    for (const row of d.remaining.rows) {
      if (row.date > until) break;
      if (row.date < addDays(today, -7)) continue;
      out.push({ key: `loan:${d.id}:${row.period}`, kind: "loan", date: row.date, title: d.name, detail: `Capital ${row.principal.toFixed(2)} · interés ${row.interest.toFixed(2)}`, amount: row.payment, href: `/deudas/${d.id}` });
    }
  }
  for (const r of recurring) {
    if (r.type === "INCOME" || r.type === "CARD_PAYMENT") continue;
    out.push({ key: `rec:${r.ruleId}:${r.date.toISOString()}`, kind: "recurring", date: r.date, title: r.description, detail: r.type === "TRANSFER" ? "Transferencia programada" : "Pago recurrente", amount: r.amount, href: "/transacciones/recurrentes" });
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
