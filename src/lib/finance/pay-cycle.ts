import { addDays, addMonths, clampedDate, daysInMonth, diffDays } from "@/lib/dates";

/** Periodicidades de nómina que reconoce Cauce. */
export type PayFrequency = "WEEKLY" | "BIWEEKLY" | "SEMIMONTHLY" | "MONTHLY";

export const PAY_FREQUENCY_LABEL: Record<PayFrequency, string> = {
  WEEKLY: "semanal",
  BIWEEKLY: "catorcenal",
  SEMIMONTHLY: "quincenal",
  MONTHLY: "mensual",
};

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/**
 * Agrupa depósitos que caen con 3 días o menos de diferencia (una nómina partida en dos
 * transferencias, o un depósito que se adelanta por fin de semana) y devuelve un día por pago.
 */
export function payDays(dates: Date[]): Date[] {
  const sorted = [...dates].sort((a, b) => a.getTime() - b.getTime());
  const out: Date[] = [];
  for (const d of sorted) {
    const last = out[out.length - 1];
    if (last && diffDays(last, d) <= 3) out[out.length - 1] = d;
    else out.push(d);
  }
  return out;
}

/**
 * Infiere la periodicidad a partir de fechas de depósito de nómina. Requiere al menos 3 pagos.
 * Catorcenal = siempre 14 días exactos; quincenal = intervalos de 13 a 17 días que varían
 * (15 y fin de mes).
 */
export function inferPayFrequency(dates: Date[]): PayFrequency | null {
  const days = payDays(dates);
  if (days.length < 3) return null;
  const gaps = days.slice(1).map((d, i) => diffDays(days[i], d));
  const m = median(gaps);
  if (m >= 5 && m <= 9) return "WEEKLY";
  if (m >= 12 && m <= 18) return gaps.every((g) => g === 14) ? "BIWEEKLY" : "SEMIMONTHLY";
  if (m >= 26 && m <= 35) return "MONTHLY";
  return null;
}

/** Siguiente fecha de pago estrictamente posterior a `after`, a partir del último pago conocido. */
export function nextPayDate(lastPay: Date, frequency: PayFrequency, after: Date): Date {
  if (frequency === "SEMIMONTHLY") {
    // Quincenas: día 15 y último día del mes.
    let y = after.getUTCFullYear();
    let m = after.getUTCMonth() + 1;
    for (let i = 0; i < 4; i++) {
      for (const day of [15, daysInMonth(y, m)]) {
        const d = clampedDate(y, m, day);
        if (d > after) return d;
      }
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }
  let d = lastPay;
  for (let i = 1; d <= after && i < 600; i++) {
    d = frequency === "WEEKLY" ? addDays(lastPay, 7 * i) : frequency === "BIWEEKLY" ? addDays(lastPay, 14 * i) : addMonths(lastPay, i, lastPay.getUTCDate());
  }
  return d;
}

/** Último día de pago en o antes de `onOrBefore` (inverso de `nextPayDate`). */
export function previousPayDate(nextPay: Date, frequency: PayFrequency): Date {
  switch (frequency) {
    case "WEEKLY":
      return addDays(nextPay, -7);
    case "BIWEEKLY":
      return addDays(nextPay, -14);
    case "MONTHLY":
      return addMonths(nextPay, -1, nextPay.getUTCDate());
    case "SEMIMONTHLY": {
      const y = nextPay.getUTCFullYear();
      const m = nextPay.getUTCMonth() + 1;
      if (nextPay.getUTCDate() <= 15) {
        const prev = clampedDate(y, m - 1, 1);
        return clampedDate(prev.getUTCFullYear(), prev.getUTCMonth() + 1, daysInMonth(prev.getUTCFullYear(), prev.getUTCMonth() + 1));
      }
      return clampedDate(y, m, 15);
    }
  }
}

/**
 * Días que hay que cubrir con el dinero actual: desde hoy (incluido) hasta el día anterior a la
 * nómina. Si la nómina es mañana, queda 1 día.
 */
export function daysToCover(today: Date, nextPay: Date): number {
  return Math.max(diffDays(today, nextPay), 1);
}

/** Próxima fecha (hoy incluido) que cae en `weekday` (0 = domingo … 6 = sábado). */
export function nextWeekday(today: Date, weekday: number): Date {
  return addDays(today, (weekday - today.getUTCDay() + 7) % 7);
}

/** Próxima fecha (hoy incluido) con ese día del mes; en meses cortos se usa el último día (31 → 28/30). */
export function nextMonthDay(today: Date, day: number): Date {
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth() + 1;
  const thisMonth = clampedDate(y, m, day);
  return thisMonth >= today ? thisMonth : clampedDate(y, m + 1, day);
}

/** Próxima quincena (hoy incluido) para dos días del mes, p. ej. [15, 31] o [10, 25]. */
export function nextSemimonthlyDay(today: Date, days: [number, number]): Date {
  const [a, b] = [...days].sort((x, y) => x - y);
  const candidates = [nextMonthDay(today, a), nextMonthDay(today, b)];
  return candidates.sort((x, y) => x.getTime() - y.getTime())[0];
}
