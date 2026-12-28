import { type MoneyInput, roundMoney, toDecimal } from "@/lib/money";
import { parseISODate } from "@/lib/dates";

/**
 * Formatos centralizados (es-MX). Ningún componente formatea dinero por su cuenta.
 */

const LOCALE = "es-MX";

const moneyFormatter = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactFormatter = new Intl.NumberFormat(LOCALE, {
  notation: "compact",
  maximumFractionDigits: 1,
});

export interface MoneyFormatOptions {
  /** Añade el sufijo " MXN" (por defecto true en cifras destacadas). */
  code?: boolean;
  /** Muestra "+" en positivos (útil en variaciones). */
  signed?: boolean;
  /** Notación compacta ($1.2 k) para ejes de gráficas. */
  compact?: boolean;
  currency?: string;
}

/** $1,000.00 MXN */
export function formatMoney(value: MoneyInput, options: MoneyFormatOptions = {}): string {
  const { code = false, signed = false, compact = false, currency = "MXN" } = options;
  const d = roundMoney(value);
  const abs = d.abs();
  const body = compact
    ? compactFormatter.format(abs.toNumber())
    : // Formateamos a partir de string para no perder precisión en montos grandes.
      formatDecimalString(abs.toFixed(2));
  const sign = d.isNegative() && !d.isZero() ? "−" : signed && d.greaterThan(0) ? "+" : "";
  return `${sign}$${body}${code ? ` ${currency}` : ""}`;
}

function formatDecimalString(fixed: string): string {
  const [int, frac] = fixed.split(".");
  // Intl acepta strings numéricos como "precisión arbitraria" en navegadores modernos;
  // para garantizar el resultado agrupamos manualmente.
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${grouped}.${frac}`;
}

export function formatAxisMoney(value: number): string {
  if (Math.abs(value) >= 1000) return `$${compactFormatter.format(value)}`;
  return `$${moneyFormatter.format(value)}`;
}

export function formatPercent(value: MoneyInput | null, options: { signed?: boolean; digits?: number } = {}): string {
  if (value === null || value === undefined) return "—";
  const { signed = false, digits = 1 } = options;
  const d = toDecimal(value);
  const sign = d.isNegative() && !d.isZero() ? "−" : signed && d.greaterThan(0) ? "+" : "";
  return `${sign}${d.abs().toFixed(digits)}%`;
}

export function formatNumber(value: number, digits = 0): string {
  return new Intl.NumberFormat(LOCALE, { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(value);
}

const dateFormatter = new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const shortDateFormatter = new Intl.DateTimeFormat(LOCALE, { day: "2-digit", month: "short", timeZone: "UTC" });
const monthFormatter = new Intl.DateTimeFormat(LOCALE, { month: "long", year: "numeric", timeZone: "UTC" });
const shortMonthFormatter = new Intl.DateTimeFormat(LOCALE, { month: "short", timeZone: "UTC" });

/** Las fechas de negocio son fechas calendario en UTC (ver lib/dates). */
export function formatDate(value: Date | string): string {
  return dateFormatter.format(typeof value === "string" ? parseISODate(value) : value).replace(/\./g, "");
}

export function formatShortDate(value: Date | string): string {
  return shortDateFormatter.format(typeof value === "string" ? parseISODate(value) : value).replace(/\./g, "");
}

/** "marzo de 2026" → "Marzo 2026" */
export function formatMonth(year: number, month: number): string {
  const s = monthFormatter.format(new Date(Date.UTC(year, month - 1, 1))).replace(" de ", " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "mar 26" para ejes. */
export function formatMonthShort(key: string): string {
  const [y, m] = key.split("-").map(Number);
  const label = shortMonthFormatter.format(new Date(Date.UTC(y, m - 1, 1))).replace(".", "");
  return `${label} ${String(y).slice(2)}`;
}

export function formatDateTime(value: Date, timeZone: string): string {
  return new Intl.DateTimeFormat(LOCALE, {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  }).format(value);
}
