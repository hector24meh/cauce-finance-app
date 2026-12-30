import "server-only";
import { db } from "@/lib/db";
import { addDays, diffDays, toISODate } from "@/lib/dates";
import { nextPayDate, type PayFrequency, payDays } from "@/lib/finance/pay-cycle";
import { Decimal, toDecimal } from "@/lib/money";

export interface RecurringSuggestion {
  key: string;
  description: string;
  type: "INCOME" | "EXPENSE";
  frequency: PayFrequency;
  amount: string;
  /** Montos distintos entre ocurrencias: se sugiere como variable. */
  variable: boolean;
  occurrences: number;
  lastDate: string;
  nextDate: string;
  accountId: string;
  categoryId: string | null;
  subcategoryId: string | null;
}

/** Clave estable de un concepto: sin números largos, fechas, referencias ni mayúsculas. */
export function conceptKey(description: string): string {
  return description
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?/g, " ")
    .replace(/\b[a-z]*\d[a-z0-9]*\b/g, " ")
    .replace(/[^a-z ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .slice(0, 4)
    .join(" ");
}

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

function frequencyOf(gaps: number[]): PayFrequency | null {
  const m = median(gaps);
  if (m >= 5 && m <= 9) return "WEEKLY";
  if (m >= 12 && m <= 18) return gaps.every((g) => g === 14) ? "BIWEEKLY" : "SEMIMONTHLY";
  if (m >= 26 && m <= 35) return "MONTHLY";
  return null;
}

/**
 * Ingresos y gastos que se repiten en el historial (importado, por correo o manual) y que aún no
 * tienen una regla recurrente. Requisitos para sugerir:
 *  - mismo concepto y tipo; semanal/catorcenal/quincenal con 3+ pagos, mensual con 2+;
 *  - intervalos regulares (la mediana define la frecuencia) y montos parecidos (±35 % de la mediana).
 * Sólo son sugerencias: nada se guarda sin que el usuario lo confirme.
 */
export async function detectRecurring(userId: string, today: Date): Promise<RecurringSuggestion[]> {
  const [txs, rules] = await Promise.all([
    db.transaction.findMany({
      where: { userId, type: { in: ["INCOME", "EXPENSE"] }, status: { not: "VOID" }, recurringTransactionId: null, isExtraordinary: false, installment: null, date: { gte: addDays(today, -400), lte: today } },
      select: { date: true, description: true, amount: true, type: true, accountId: true, categoryId: true, subcategoryId: true },
      orderBy: { date: "asc" },
    }),
    db.recurringTransaction.findMany({ where: { userId, isActive: true }, select: { description: true, type: true, amount: true } }),
  ]);
  const covered = rules.map((r) => ({ key: conceptKey(r.description), type: r.type, amount: toDecimal(r.amount) }));

  const groups = new Map<string, typeof txs>();
  for (const t of txs) {
    const key = conceptKey(t.description);
    if (key.length < 3) continue;
    const k = `${t.type}|${key}`;
    groups.set(k, [...(groups.get(k) ?? []), t]);
  }

  const out: RecurringSuggestion[] = [];
  for (const [k, items] of groups) {
    const [type, key] = k.split("|") as ["INCOME" | "EXPENSE", string];
    const days = payDays(items.map((i) => i.date));
    if (days.length < 2) continue;
    const gaps = days.slice(1).map((d, i) => diffDays(days[i], d));
    const freq = frequencyOf(gaps);
    if (!freq || (freq !== "MONTHLY" && days.length < 3)) continue;
    // Intervalos irregulares (p. ej. compras frecuentes en el mismo súper) no son un pago fijo.
    const m = median(gaps);
    if (gaps.filter((g) => Math.abs(g - m) <= Math.max(3, m * 0.25)).length < gaps.length * 0.75) continue;
    const amounts = items.map((i) => Number(i.amount));
    const mid = median(amounts);
    if (amounts.filter((a) => Math.abs(a - mid) <= mid * 0.35).length < amounts.length * 0.75) continue;
    if (covered.some((c) => c.type === type && (c.key === key || c.key.startsWith(key) || key.startsWith(c.key) || (c.amount.minus(mid).abs().lte(mid * 0.1) && c.key.split(" ")[0] === key.split(" ")[0])))) continue;
    const last = items[items.length - 1];
    const next = nextPayDate(days[days.length - 1], freq, today);
    out.push({
      key: k,
      description: last.description.slice(0, 120),
      type,
      frequency: freq,
      amount: new Decimal(mid).toFixed(2),
      variable: Math.max(...amounts) - Math.min(...amounts) > mid * 0.05,
      occurrences: items.length,
      lastDate: toISODate(last.date),
      nextDate: toISODate(next),
      accountId: last.accountId,
      categoryId: last.categoryId,
      subcategoryId: last.subcategoryId,
    });
  }
  return out.sort((a, b) => (a.type === b.type ? b.occurrences - a.occurrences : a.type === "INCOME" ? -1 : 1)).slice(0, 12);
}
