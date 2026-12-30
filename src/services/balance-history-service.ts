import "server-only";
import { addDays, monthKeysBetween, toISODate } from "@/lib/dates";
import { Decimal, toDecimal, ZERO } from "@/lib/money";
import { db } from "@/lib/db";
import { dailyNetEffects, monthlyNetEffectsByAccount, monthlyPrincipalByDebt, preOpeningEffects } from "@/repositories/ledger-repository";

/**
 * Saldo diario de un conjunto de cuentas entre dos fechas. `initialBalance` debe ser el saldo base
 * efectivo de la cuenta (saldo inicial − movimientos anteriores a la apertura).
 */
export async function dailyBalanceSeries(
  userId: string,
  accounts: { id: string; initialBalance: Decimal }[],
  from: Date,
  to: Date,
): Promise<{ date: string; balance: Decimal }[]> {
  const ids = accounts.map((a) => a.id);
  const initial = accounts.reduce((acc, a) => acc.plus(a.initialBalance), ZERO);
  // Saldo de apertura del rango: todo lo anterior a `from`.
  const before = await dailyNetEffects(userId, ids, new Date(Date.UTC(1900, 0, 1)), addDays(from, -1));
  let balance = before.reduce((acc, r) => acc.plus(r.total), initial);
  const effects = new Map((await dailyNetEffects(userId, ids, from, to)).map((r) => [r.date, r.total]));
  const series: { date: string; balance: Decimal }[] = [];
  for (let d = from; d.getTime() <= to.getTime(); d = addDays(d, 1)) {
    const key = toISODate(d);
    balance = balance.plus(effects.get(key) ?? ZERO);
    series.push({ date: key, balance });
  }
  return series;
}

export interface NetWorthPoint {
  month: string;
  assets: Decimal;
  liabilities: Decimal;
  netWorth: Decimal;
  liquid: Decimal;
  /** Adeudo en tarjetas al cierre del mes. */
  cardDebt: Decimal;
}

/**
 * Patrimonio neto al cierre de cada mes, reconstruido desde el libro mayor:
 * saldos de cuentas (activos; tarjetas en negativo = pasivo) − saldos insolutos de deudas.
 */
export async function netWorthHistory(userId: string, from: Date, to: Date): Promise<NetWorthPoint[]> {
  const [accounts, debts, effects, principal, preOpening] = await Promise.all([
    db.account.findMany({ where: { userId }, select: { id: true, type: true, initialBalance: true, openedOn: true } }),
    db.debt.findMany({ where: { userId }, select: { id: true, originalAmount: true, startDate: true } }),
    monthlyNetEffectsByAccount(userId, to),
    monthlyPrincipalByDebt(userId, to),
    preOpeningEffects(userId),
  ]);
  const months = monthKeysBetween(from, to);
  const firstMonth = months[0];
  // Cada cuenta aporta desde su primer dato conocido (apertura o movimiento más antiguo). Su base es el
  // saldo base efectivo: saldo inicial − movimientos anteriores a la apertura (ya incluidos en él).
  const firstEffectMonth = new Map<string, string>();
  for (const e of effects) if (!firstEffectMonth.has(e.accountId) || e.month < firstEffectMonth.get(e.accountId)!) firstEffectMonth.set(e.accountId, e.month);
  const running = new Map(accounts.map((a) => [a.id, ZERO]));
  const openingMonth = new Map(
    accounts.map((a) => {
      const opened = toISODate(a.openedOn).slice(0, 7);
      const first = firstEffectMonth.get(a.id);
      return [a.id, first && first < opened ? first : opened];
    }),
  );
  const pendingOpening = new Map<string, Decimal>();
  for (const a of accounts) {
    const base = toDecimal(a.initialBalance).minus(preOpening.get(a.id)?.cleared ?? ZERO);
    if (openingMonth.get(a.id)! < firstMonth) running.set(a.id, base);
    else pendingOpening.set(a.id, base);
  }
  const effectsByMonth = new Map<string, { accountId: string; total: Decimal }[]>();
  for (const e of effects) {
    if (e.month < firstMonth) running.set(e.accountId, (running.get(e.accountId) ?? ZERO).plus(e.total));
    else (effectsByMonth.get(e.month) ?? effectsByMonth.set(e.month, []).get(e.month)!).push(e);
  }
  const paid = new Map<string, Decimal>();
  const principalByMonth = new Map<string, { debtId: string; total: Decimal }[]>();
  for (const p of principal) {
    if (p.month < firstMonth) paid.set(p.debtId, (paid.get(p.debtId) ?? ZERO).plus(p.total));
    else (principalByMonth.get(p.month) ?? principalByMonth.set(p.month, []).get(p.month)!).push(p);
  }
  const typeById = new Map(accounts.map((a) => [a.id, a.type]));
  const points: NetWorthPoint[] = [];
  for (const month of months) {
    for (const [id, initial] of pendingOpening) {
      if (openingMonth.get(id)! <= month) {
        running.set(id, (running.get(id) ?? ZERO).plus(initial));
        pendingOpening.delete(id);
      }
    }
    for (const e of effectsByMonth.get(month) ?? []) running.set(e.accountId, (running.get(e.accountId) ?? ZERO).plus(e.total));
    for (const p of principalByMonth.get(month) ?? []) paid.set(p.debtId, (paid.get(p.debtId) ?? ZERO).plus(p.total));
    let assets = ZERO;
    let liabilities = ZERO;
    let liquid = ZERO;
    let cardDebt = ZERO;
    for (const [id, bal] of running) {
      const type = typeById.get(id);
      if (type === "CREDIT_CARD") {
        if (bal.isNegative()) {
          liabilities = liabilities.plus(bal.negated());
          cardDebt = cardDebt.plus(bal.negated());
        } else assets = assets.plus(bal);
      } else {
        assets = assets.plus(bal);
        if (type !== "INVESTMENT") liquid = liquid.plus(bal);
      }
    }
    for (const d of debts) {
      if (toISODate(d.startDate).slice(0, 7) > month) continue;
      liabilities = liabilities.plus(Decimal.max(toDecimal(d.originalAmount).minus(paid.get(d.id) ?? ZERO), ZERO));
    }
    points.push({ month, assets, liabilities, netWorth: assets.minus(liabilities), liquid, cardDebt });
  }
  return points;
}
