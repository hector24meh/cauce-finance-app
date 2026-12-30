import { addDays, addMonths, clampedDate, daysInMonth } from "@/lib/dates";

export type RecurrenceFrequency =
  | "WEEKLY"
  | "BIWEEKLY"
  | "SEMIMONTHLY"
  | "MONTHLY"
  | "BIMONTHLY"
  | "QUARTERLY"
  | "ANNUAL";

/** Ocurrencias equivalentes por mes (para promedios y proyecciones). */
export const OCCURRENCES_PER_MONTH: Record<RecurrenceFrequency, number> = {
  WEEKLY: 52 / 12,
  BIWEEKLY: 26 / 12,
  SEMIMONTHLY: 2,
  MONTHLY: 1,
  BIMONTHLY: 1 / 2,
  QUARTERLY: 1 / 3,
  ANNUAL: 1 / 12,
};

/**
 * n-ésima ocurrencia (0-based) a partir de la fecha de inicio. Usar el índice en lugar de
 * encadenar fechas evita la "deriva" de 31 → 28 → 28 en meses cortos.
 */
export function occurrenceAt(start: Date, frequency: RecurrenceFrequency, index: number, monthDays: number[] = []): Date {
  // Reglas mensuales con día fijo (p. ej. 31): el día deseado se conserva aunque el inicio caiga en un mes corto.
  const day = monthDays.length === 1 ? monthDays[0] : start.getUTCDate();
  switch (frequency) {
    case "WEEKLY":
      return addDays(start, 7 * index);
    case "BIWEEKLY":
      return addDays(start, 14 * index);
    case "MONTHLY":
      return addMonths(start, index, day);
    case "BIMONTHLY":
      return addMonths(start, 2 * index, day);
    case "QUARTERLY":
      return addMonths(start, 3 * index, day);
    case "ANNUAL":
      return addMonths(start, 12 * index, day);
    case "SEMIMONTHLY": {
      // Quincenas: por omisión el 15 y el último día del mes; o dos días propios (31 = último día,
      // se ajusta en meses cortos). El inicio determina la primera.
      const [d1, d2] = monthDays.length === 2 ? [...monthDays].sort((a, b) => a - b) : [15, 31];
      const y = start.getUTCFullYear();
      const m = start.getUTCMonth() + 1;
      const firstIsMid = day <= d1;
      const offset = index + (firstIsMid ? 0 : 1);
      const monthOffset = Math.floor(offset / 2);
      const isMid = offset % 2 === 0;
      const target = clampedDate(y, m + monthOffset, 1);
      const ty = target.getUTCFullYear();
      const tm = target.getUTCMonth() + 1;
      return clampedDate(ty, tm, Math.min(isMid ? d1 : d2, daysInMonth(ty, tm)));
    }
  }
}

/** Ocurrencias dentro de [from, to], respetando inicio y fin de la regla. */
export function occurrencesBetween(
  rule: { startDate: Date; endDate?: Date | null; frequency: RecurrenceFrequency; monthDays?: number[] },
  from: Date,
  to: Date,
  limit = 2000,
): Date[] {
  const result: Date[] = [];
  const end = rule.endDate && rule.endDate < to ? rule.endDate : to;
  for (let i = 0; i < limit; i++) {
    const d = occurrenceAt(rule.startDate, rule.frequency, i, rule.monthDays);
    if (d.getTime() > end.getTime()) break;
    if (d.getTime() >= from.getTime()) result.push(d);
  }
  return result;
}
