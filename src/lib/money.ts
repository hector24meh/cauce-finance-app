import Decimal from "decimal.js";

/**
 * Representación monetaria exacta. Toda la aritmética de dinero pasa por aquí.
 * Prisma devuelve su propia clase Decimal (compatible con decimal.js); `toDecimal`
 * la normaliza vía string para evitar problemas de `instanceof` entre copias.
 */
Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };
export type MoneyInput = Decimal.Value | { toString(): string } | null | undefined;

export const ZERO = new Decimal(0);

export function toDecimal(value: MoneyInput): Decimal {
  if (value === null || value === undefined || value === "") return new Decimal(0);
  if (value instanceof Decimal) return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new RangeError("Monto no finito");
    return new Decimal(value);
  }
  return new Decimal(value.toString());
}

/** Redondea a centavos (half-up, convención bancaria en México). */
export function roundMoney(value: MoneyInput): Decimal {
  return toDecimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function sum(values: Iterable<MoneyInput>): Decimal {
  let total = new Decimal(0);
  for (const v of values) total = total.plus(toDecimal(v));
  return total;
}

export function sumBy<T>(items: Iterable<T>, pick: (item: T) => MoneyInput): Decimal {
  let total = new Decimal(0);
  for (const item of items) total = total.plus(toDecimal(pick(item)));
  return total;
}

/**
 * División segura: devuelve null si el divisor es cero (el consumidor decide qué mostrar).
 * Nunca lanza ni devuelve Infinity/NaN.
 */
export function safeDivide(numerator: MoneyInput, denominator: MoneyInput): Decimal | null {
  const d = toDecimal(denominator);
  if (d.isZero()) return null;
  return toDecimal(numerator).dividedBy(d);
}

/** Porcentaje (0–100) seguro. */
export function percentOf(part: MoneyInput, whole: MoneyInput): Decimal | null {
  const r = safeDivide(part, whole);
  return r === null ? null : r.times(100);
}

/** Variación porcentual respecto a un valor anterior; null si no hay base. */
export function percentChange(current: MoneyInput, previous: MoneyInput): Decimal | null {
  const prev = toDecimal(previous);
  if (prev.isZero()) return null;
  return toDecimal(current).minus(prev).dividedBy(prev.abs()).times(100);
}

export function maxDecimal(a: MoneyInput, b: MoneyInput): Decimal {
  return Decimal.max(toDecimal(a), toDecimal(b));
}

export function minDecimal(a: MoneyInput, b: MoneyInput): Decimal {
  return Decimal.min(toDecimal(a), toDecimal(b));
}

/** Serialización segura hacia el cliente (string con 2 decimales). */
export function moneyToString(value: MoneyInput): string {
  return roundMoney(value).toFixed(2);
}

/** Convierte a number SÓLO para visualización (gráficas). Nunca para persistir o sumar. */
export function toChartNumber(value: MoneyInput): number {
  return roundMoney(value).toNumber();
}

/**
 * Divide un total en `parts` partes de centavos exactos; el residuo se asigna a la última.
 * Garantiza que la suma de las partes sea exactamente el total.
 */
export function splitEvenly(total: MoneyInput, parts: number): Decimal[] {
  if (!Number.isInteger(parts) || parts < 1) throw new RangeError("parts debe ser entero ≥ 1");
  const t = roundMoney(total);
  const base = t.dividedBy(parts).toDecimalPlaces(2, Decimal.ROUND_DOWN);
  const result = Array.from({ length: parts }, () => base);
  result[parts - 1] = t.minus(base.times(parts - 1));
  return result;
}

/** Parseo tolerante de montos escritos por usuarios o en CSV: "$1,234.50", "1 234,50", "(120.00)". */
export function parseMoney(raw: string): Decimal | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/mxn|\$|\s/gi, "");
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  }
  if (s.endsWith("-")) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    // El separador que aparece al final es el decimal.
    s = lastComma > lastDot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (lastComma > -1) {
    // "1,234" (miles) vs "12,50" (decimal): decimal si hay exactamente 1–2 dígitos tras la coma.
    s = /,\d{1,2}$/.test(s) && s.split(",").length === 2 ? s.replace(",", ".") : s.replace(/,/g, "");
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const value = new Decimal(s);
  return roundMoney(negative ? value.negated() : value);
}

/** Niega un monto serializado sin pasar por number. */
export function negateMoney(value: MoneyInput): string {
  return roundMoney(value).negated().toFixed(2);
}
