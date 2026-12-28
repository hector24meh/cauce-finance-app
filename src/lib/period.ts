import { addDays, diffDays, isValidISODate, makeDate, monthRange, parseISODate, previousMonth, toISODate } from "@/lib/dates";
import { formatDate, formatMonth } from "@/lib/format";

export interface PeriodParams {
  year?: string;
  month?: string;
  from?: string;
  to?: string;
  accountId?: string;
  categoryId?: string;
}

export interface ResolvedPeriod {
  kind: "month" | "year" | "range";
  from: Date;
  to: Date;
  previousFrom: Date;
  previousTo: Date;
  label: string;
  previousLabel: string;
  accountId?: string;
  categoryId?: string;
  /** Fecha de corte para saldos: el fin del periodo o hoy, lo que ocurra primero. */
  asOf: Date;
}

const CUID = /^c[a-z0-9]{20,32}$/;

/**
 * Resuelve los filtros globales. Prioridad: rango explícito > año+mes > año > mes actual.
 * El periodo anterior tiene la misma naturaleza (mes anterior, año anterior o rango de igual duración).
 */
export function resolvePeriod(params: PeriodParams, today: Date): ResolvedPeriod {
  const accountId = params.accountId && CUID.test(params.accountId) ? params.accountId : undefined;
  const categoryId = params.categoryId && CUID.test(params.categoryId) ? params.categoryId : undefined;
  const year = Number(params.year);
  const month = Number(params.month);
  const validYear = Number.isInteger(year) && year >= 1990 && year <= 2100;
  const validMonth = Number.isInteger(month) && month >= 1 && month <= 12;
  let base: Omit<ResolvedPeriod, "asOf" | "accountId" | "categoryId">;

  if (params.from && params.to && isValidISODate(params.from) && isValidISODate(params.to) && params.from <= params.to) {
    const from = parseISODate(params.from);
    const to = parseISODate(params.to);
    const length = diffDays(from, to) + 1;
    const previousTo = addDays(from, -1);
    const previousFrom = addDays(previousTo, -(length - 1));
    base = { kind: "range", from, to, previousFrom, previousTo, label: `${formatDate(from)} – ${formatDate(to)}`, previousLabel: "periodo anterior" };
  } else if (validYear && !validMonth && params.month === "all") {
    base = {
      kind: "year",
      from: makeDate(year, 1, 1),
      to: makeDate(year, 12, 31),
      previousFrom: makeDate(year - 1, 1, 1),
      previousTo: makeDate(year - 1, 12, 31),
      label: String(year),
      previousLabel: String(year - 1),
    };
  } else {
    const y = validYear ? year : today.getUTCFullYear();
    const m = validMonth ? month : today.getUTCMonth() + 1;
    const { start, end } = monthRange(y, m);
    const prev = previousMonth(y, m);
    const p = monthRange(prev.year, prev.month);
    base = { kind: "month", from: start, to: end, previousFrom: p.start, previousTo: p.end, label: formatMonth(y, m), previousLabel: formatMonth(prev.year, prev.month) };
  }
  const asOf = base.to.getTime() < today.getTime() ? base.to : today;
  return { ...base, accountId, categoryId, asOf };
}

export function periodToSearch(p: ResolvedPeriod): Record<string, string> {
  const out: Record<string, string> = { from: toISODate(p.from), to: toISODate(p.to) };
  if (p.accountId) out.accountId = p.accountId;
  if (p.categoryId) out.categoryId = p.categoryId;
  return out;
}
