/**
 * Fechas de negocio = fechas calendario ("YYYY-MM-DD"), representadas como Date a
 * medianoche UTC (así las devuelve Prisma para columnas @db.Date). Toda la aritmética
 * se hace en UTC, de modo que el huso horario del servidor nunca altera el mes o el año.
 * La zona horaria del usuario sólo se usa para determinar "hoy".
 */

export type ISODate = string; // YYYY-MM-DD
export type MonthKey = string; // YYYY-MM

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidISODate(value: string): boolean {
  const m = ISO_RE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12) return false;
  return d >= 1 && d <= daysInMonth(y, mo);
}

export function parseISODate(value: ISODate): Date {
  if (!isValidISODate(value)) throw new RangeError(`Fecha inválida: ${value}`);
  return new Date(`${value}T00:00:00.000Z`);
}

export function toISODate(date: Date): ISODate {
  return date.toISOString().slice(0, 10);
}

export function makeDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Fecha con día ajustado al último día del mes si no existe (31 → 28/29/30). */
export function clampedDate(year: number, month: number, day: number): Date {
  // Normaliza meses fuera de rango (p. ej. 13 → enero del año siguiente).
  const y = year + Math.floor((month - 1) / 12);
  const m = ((((month - 1) % 12) + 12) % 12) + 1;
  return makeDate(y, m, Math.min(day, daysInMonth(y, m)));
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

/** Suma meses conservando el día cuando existe; si no, el último día del mes. */
export function addMonths(date: Date, months: number, anchorDay?: number): Date {
  const day = anchorDay ?? date.getUTCDate();
  return clampedDate(date.getUTCFullYear(), date.getUTCMonth() + 1 + months, day);
}

export function startOfMonth(date: Date): Date {
  return makeDate(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

export function endOfMonth(date: Date): Date {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1;
  return makeDate(y, m, daysInMonth(y, m));
}

export function monthKey(date: Date): MonthKey {
  return toISODate(date).slice(0, 7);
}

export function parseMonthKey(key: MonthKey): { year: number; month: number } {
  const [year, month] = key.split("-").map(Number);
  return { year, month };
}

export function monthRange(year: number, month: number): { start: Date; end: Date } {
  return { start: makeDate(year, month, 1), end: makeDate(year, month, daysInMonth(year, month)) };
}

export function previousMonth(year: number, month: number): { year: number; month: number } {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

export function nextMonth(year: number, month: number): { year: number; month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

/** Lista de claves de mes desde `from` hasta `to` (inclusive). */
export function monthKeysBetween(from: Date, to: Date): MonthKey[] {
  const keys: MonthKey[] = [];
  let y = from.getUTCFullYear();
  let m = from.getUTCMonth() + 1;
  const endY = to.getUTCFullYear();
  const endM = to.getUTCMonth() + 1;
  while (y < endY || (y === endY && m <= endM)) {
    keys.push(`${y}-${String(m).padStart(2, "0")}`);
    ({ year: y, month: m } = nextMonth(y, m));
  }
  return keys;
}

/** Diferencia en días calendario (b − a). */
export function diffDays(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** Meses completos y fraccionales entre dos fechas (aprox. por días / 30.4375). */
export function diffMonthsFractional(a: Date, b: Date): number {
  return diffDays(a, b) / 30.4375;
}

/** Diferencia en meses calendario (b − a), ignorando el día. */
export function diffCalendarMonths(a: Date, b: Date): number {
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
}

/** "Hoy" como fecha calendario en la zona horaria del usuario. */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return parseISODate(parts);
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function minDate(a: Date, b: Date): Date {
  return a.getTime() <= b.getTime() ? a : b;
}

export function maxDate(a: Date, b: Date): Date {
  return a.getTime() >= b.getTime() ? a : b;
}
