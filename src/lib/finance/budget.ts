import { Decimal, type MoneyInput, percentOf, toDecimal, ZERO } from "@/lib/money";

export type BudgetStatus = "ok" | "warning" | "over";

export interface BudgetLine {
  limit: Decimal;
  spent: Decimal;
  remaining: Decimal;
  /** % utilizado (puede superar 100). */
  usedPct: Decimal;
  status: BudgetStatus;
}

/**
 * Estado de una partida: consumido = gasto neto (egresos − reembolsos) del periodo.
 * "warning" a partir del umbral de alerta; "over" al superar el 100 %.
 */
export function budgetLine(limit: MoneyInput, spent: MoneyInput, alertThreshold: number): BudgetLine {
  const l = toDecimal(limit);
  const s = Decimal.max(toDecimal(spent), ZERO);
  const usedPct = percentOf(s, l) ?? (s.greaterThan(0) ? new Decimal(100) : ZERO);
  const status: BudgetStatus = usedPct.greaterThan(100) ? "over" : usedPct.gte(alertThreshold) ? "warning" : "ok";
  return { limit: l, spent: s, remaining: l.minus(s), usedPct, status };
}

/**
 * Ritmo de gasto: proyecta el consumo al cierre del periodo de forma lineal según los días
 * transcurridos. Útil para avisar antes de exceder.
 */
export function projectedSpend(spent: MoneyInput, elapsedDays: number, totalDays: number): Decimal {
  if (elapsedDays <= 0) return toDecimal(spent);
  return toDecimal(spent).times(totalDays).dividedBy(Math.min(elapsedDays, totalDays));
}
