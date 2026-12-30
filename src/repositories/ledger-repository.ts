import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { toISODate } from "@/lib/dates";
import { Decimal, toDecimal, ZERO } from "@/lib/money";

/**
 * Fecha calendario como literal SQL. Se envía como texto "YYYY-MM-DD" y no como Date: un Date
 * se transmite como instante y PostgreSQL lo convertiría con la zona horaria de la sesión
 * (p. ej. 2026-12-01T00:00Z → 2026-11-30 en UTC−6), desplazando los rangos un día.
 */
function sqlDate(date: Date) {
  return Prisma.sql`${toISODate(date)}::date`;
}

/**
 * Agregaciones del libro mayor en SQL. Replican exactamente `lib/finance/ledger.ts`
 * (las pruebas de integración verifican que ambos coincidan):
 *   origen:  INCOME/REFUND/ADJUSTMENT suman; el resto resta.
 *   destino: TRANSFER/CARD_PAYMENT/GOAL_CONTRIBUTION suman en la cuenta destino.
 * Todas las consultas están filtradas por userId y son parametrizadas.
 */

const ORIGIN_EFFECT = Prisma.sql`CASE WHEN t."type" IN ('INCOME','REFUND','ADJUSTMENT') THEN t."amount" ELSE -t."amount" END`;

function asOfClause(asOf?: Date) {
  return asOf ? Prisma.sql`AND t."date" <= ${sqlDate(asOf)}` : Prisma.empty;
}

export interface AccountBalances {
  cleared: Decimal;
  pending: Decimal;
}

/** Efecto neto de movimientos por cuenta (sin saldo inicial), separado por estado. */
export async function netEffectsByAccount(userId: string, asOf?: Date): Promise<Map<string, AccountBalances>> {
  const rows = await db.$queryRaw<{ account_id: string; status: string; total: Prisma.Decimal }[]>`
    SELECT account_id, status, SUM(v) AS total FROM (
      SELECT t."accountId" AS account_id, t."status"::text AS status, ${ORIGIN_EFFECT} AS v
        FROM "Transaction" t
       WHERE t."userId" = ${userId} AND t."status" <> 'VOID' ${asOfClause(asOf)}
      UNION ALL
      SELECT t."destinationAccountId", t."status"::text, t."amount"
        FROM "Transaction" t
       WHERE t."userId" = ${userId} AND t."status" <> 'VOID' AND t."destinationAccountId" IS NOT NULL ${asOfClause(asOf)}
    ) e
    GROUP BY account_id, status`;
  const map = new Map<string, AccountBalances>();
  for (const r of rows) {
    const entry = map.get(r.account_id) ?? { cleared: ZERO, pending: ZERO };
    if (r.status === "CLEARED") entry.cleared = entry.cleared.plus(toDecimal(r.total));
    else entry.pending = entry.pending.plus(toDecimal(r.total));
    map.set(r.account_id, entry);
  }
  return map;
}

/** Efecto neto confirmado por cuenta y por mes (para reconstruir saldos históricos). */
export async function monthlyNetEffectsByAccount(
  userId: string,
  to: Date,
): Promise<{ accountId: string; month: string; total: Decimal }[]> {
  const rows = await db.$queryRaw<{ account_id: string; month: string; total: Prisma.Decimal }[]>`
    SELECT account_id, month, SUM(v) AS total FROM (
      SELECT t."accountId" AS account_id, to_char(t."date", 'YYYY-MM') AS month, ${ORIGIN_EFFECT} AS v
        FROM "Transaction" t
       WHERE t."userId" = ${userId} AND t."status" = 'CLEARED' AND t."date" <= ${sqlDate(to)}
      UNION ALL
      SELECT t."destinationAccountId", to_char(t."date", 'YYYY-MM'), t."amount"
        FROM "Transaction" t
       WHERE t."userId" = ${userId} AND t."status" = 'CLEARED' AND t."destinationAccountId" IS NOT NULL AND t."date" <= ${sqlDate(to)}
    ) e
    GROUP BY account_id, month
    ORDER BY month`;
  return rows.map((r) => ({ accountId: r.account_id, month: r.month, total: toDecimal(r.total) }));
}

/** Efecto neto confirmado por día de una cuenta (evolución de saldo). */
export async function dailyNetEffects(
  userId: string,
  accountIds: string[],
  from: Date,
  to: Date,
): Promise<{ date: string; total: Decimal }[]> {
  if (accountIds.length === 0) return [];
  const rows = await db.$queryRaw<{ day: string; total: Prisma.Decimal }[]>`
    SELECT day, SUM(v) AS total FROM (
      SELECT to_char(t."date", 'YYYY-MM-DD') AS day, ${ORIGIN_EFFECT} AS v
        FROM "Transaction" t
       WHERE t."userId" = ${userId} AND t."status" = 'CLEARED' AND t."accountId" IN (${Prisma.join(accountIds)})
         AND t."date" BETWEEN ${sqlDate(from)} AND ${sqlDate(to)}
      UNION ALL
      SELECT to_char(t."date", 'YYYY-MM-DD'), t."amount"
        FROM "Transaction" t
       WHERE t."userId" = ${userId} AND t."status" = 'CLEARED' AND t."destinationAccountId" IN (${Prisma.join(accountIds)})
         AND t."date" BETWEEN ${sqlDate(from)} AND ${sqlDate(to)}
    ) e
    GROUP BY day ORDER BY day`;
  return rows.map((r) => ({ date: r.day, total: toDecimal(r.total) }));
}

export interface PeriodFilter {
  from: Date;
  to: Date;
  accountId?: string;
  categoryId?: string;
}

function filterClauses(f: PeriodFilter) {
  return Prisma.sql`
    AND t."date" BETWEEN ${sqlDate(f.from)} AND ${sqlDate(f.to)}
    ${f.accountId ? Prisma.sql`AND t."accountId" = ${f.accountId}` : Prisma.empty}
    ${f.categoryId ? Prisma.sql`AND t."categoryId" = ${f.categoryId}` : Prisma.empty}`;
}

export interface MonthlyIncomeExpense {
  month: string;
  income: Decimal;
  expense: Decimal; // neto de reembolsos
  extraordinaryIncome: Decimal;
}

/** Ingresos y gasto neto por mes. Transferencias, pagos de tarjeta y abonos a capital quedan fuera. */
export async function monthlyIncomeExpense(userId: string, f: PeriodFilter): Promise<MonthlyIncomeExpense[]> {
  const rows = await db.$queryRaw<{ month: string; income: Prisma.Decimal; expense: Prisma.Decimal; extra: Prisma.Decimal }[]>`
    SELECT to_char(t."date", 'YYYY-MM') AS month,
           COALESCE(SUM(t."amount") FILTER (WHERE t."type" = 'INCOME'), 0) AS income,
           COALESCE(SUM(t."amount") FILTER (WHERE t."type" = 'EXPENSE'), 0)
             - COALESCE(SUM(t."amount") FILTER (WHERE t."type" = 'REFUND'), 0) AS expense,
           COALESCE(SUM(t."amount") FILTER (WHERE t."type" = 'INCOME' AND t."isExtraordinary"), 0) AS extra
      FROM "Transaction" t
     WHERE t."userId" = ${userId} AND t."status" = 'CLEARED'
       AND t."type" IN ('INCOME','EXPENSE','REFUND')
       ${filterClauses(f)}
     GROUP BY month ORDER BY month`;
  return rows.map((r) => ({
    month: r.month,
    income: toDecimal(r.income),
    expense: toDecimal(r.expense),
    extraordinaryIncome: toDecimal(r.extra),
  }));
}

export interface CategoryTotal {
  categoryId: string | null;
  month: string;
  total: Decimal;
}

/** Gasto neto (EXPENSE − REFUND) por categoría y mes. */
export async function expenseByCategoryMonth(userId: string, f: PeriodFilter): Promise<CategoryTotal[]> {
  const rows = await db.$queryRaw<{ category_id: string | null; month: string; total: Prisma.Decimal }[]>`
    SELECT t."categoryId" AS category_id, to_char(t."date", 'YYYY-MM') AS month,
           SUM(CASE WHEN t."type" = 'EXPENSE' THEN t."amount" ELSE -t."amount" END) AS total
      FROM "Transaction" t
     WHERE t."userId" = ${userId} AND t."status" = 'CLEARED' AND t."type" IN ('EXPENSE','REFUND')
       ${filterClauses(f)}
     GROUP BY category_id, month`;
  return rows.map((r) => ({ categoryId: r.category_id, month: r.month, total: toDecimal(r.total) }));
}

/** Suma de pagos de deuda (capital + intereses) por mes. */
export async function monthlyDebtService(userId: string, from: Date, to: Date): Promise<Map<string, Decimal>> {
  const rows = await db.$queryRaw<{ month: string; total: Prisma.Decimal }[]>`
    SELECT to_char(p."date", 'YYYY-MM') AS month, SUM(p."principal" + p."interest") AS total
      FROM "DebtPayment" p
     WHERE p."userId" = ${userId} AND p."date" BETWEEN ${sqlDate(from)} AND ${sqlDate(to)}
     GROUP BY month`;
  return new Map(rows.map((r) => [r.month, toDecimal(r.total)]));
}

/** Capital pagado por deuda hasta una fecha. */
export async function principalPaidByDebt(userId: string, asOf?: Date): Promise<Map<string, Decimal>> {
  const rows = await db.$queryRaw<{ debt_id: string; total: Prisma.Decimal }[]>`
    SELECT p."debtId" AS debt_id, SUM(p."principal") AS total
      FROM "DebtPayment" p
     WHERE p."userId" = ${userId} ${asOf ? Prisma.sql`AND p."date" <= ${sqlDate(asOf)}` : Prisma.empty}
     GROUP BY p."debtId"`;
  return new Map(rows.map((r) => [r.debt_id, toDecimal(r.total)]));
}

/** Capital pagado por deuda y mes (para reconstruir pasivos históricos). */
export async function monthlyPrincipalByDebt(userId: string, to: Date): Promise<{ debtId: string; month: string; total: Decimal }[]> {
  const rows = await db.$queryRaw<{ debt_id: string; month: string; total: Prisma.Decimal }[]>`
    SELECT p."debtId" AS debt_id, to_char(p."date", 'YYYY-MM') AS month, SUM(p."principal") AS total
      FROM "DebtPayment" p
     WHERE p."userId" = ${userId} AND p."date" <= ${sqlDate(to)}
     GROUP BY debt_id, month ORDER BY month`;
  return rows.map((r) => ({ debtId: r.debt_id, month: r.month, total: toDecimal(r.total) }));
}

export interface AccountHistoryRow {
  id: string;
  date: Date;
  description: string;
  type: string;
  status: string;
  amount: Decimal;
  /** Efecto con signo sobre ESTA cuenta. */
  effect: Decimal;
  /** Saldo confirmado después del movimiento (null para pendientes/anulados). */
  runningBalance: Decimal | null;
  categoryName: string | null;
  categoryColor: string | null;
  counterpartName: string | null;
}

/**
 * Historial de una cuenta con saldo acumulado calculado por función ventana.
 * El orden es determinista (fecha, creación, id) para que el saldo sea reproducible.
 */
export async function accountHistory(userId: string, accountId: string, initialBalance: Decimal, page: number, pageSize: number) {
  const offset = (page - 1) * pageSize;
  const rows = await db.$queryRaw<
    {
      id: string; date: Date; description: string; type: string; status: string; amount: Prisma.Decimal;
      effect: Prisma.Decimal; running: Prisma.Decimal | null; category_name: string | null; category_color: string | null; counterpart: string | null;
    }[]
  >`
    WITH movements AS (
      SELECT t."id", t."date", t."createdAt", t."description", t."type"::text AS type, t."status"::text AS status, t."amount",
             CASE WHEN t."accountId" = ${accountId} THEN ${ORIGIN_EFFECT} ELSE t."amount" END AS effect,
             t."categoryId",
             CASE WHEN t."accountId" = ${accountId} THEN t."destinationAccountId" ELSE t."accountId" END AS counterpart_id
        FROM "Transaction" t
       WHERE t."userId" = ${userId} AND (t."accountId" = ${accountId} OR t."destinationAccountId" = ${accountId})
    ), ledger AS (
      SELECT m.*,
             CASE WHEN m.status = 'CLEARED'
                  THEN SUM(CASE WHEN m.status = 'CLEARED' THEN m.effect ELSE 0 END)
                       OVER (ORDER BY m."date", m."createdAt", m."id" ROWS UNBOUNDED PRECEDING)
             END AS running
        FROM movements m
    )
    SELECT l."id", l."date", l."description", l.type, l.status, l."amount", l.effect, l.running,
           c."name" AS category_name, c."color" AS category_color, a."name" AS counterpart
      FROM ledger l
      LEFT JOIN "Category" c ON c."id" = l."categoryId"
      LEFT JOIN "Account" a ON a."id" = l.counterpart_id
     ORDER BY l."date" DESC, l."createdAt" DESC, l."id" DESC
     LIMIT ${pageSize} OFFSET ${offset}`;
  const total = await db.transaction.count({ where: { userId, OR: [{ accountId }, { destinationAccountId: accountId }] } });
  return {
    total,
    rows: rows.map<AccountHistoryRow>((r) => ({
      id: r.id,
      date: r.date,
      description: r.description,
      type: r.type,
      status: r.status,
      amount: toDecimal(r.amount),
      effect: toDecimal(r.effect),
      runningBalance: r.running === null ? null : initialBalance.plus(toDecimal(r.running)),
      categoryName: r.category_name,
      categoryColor: r.category_color,
      counterpartName: r.counterpart,
    })),
  };
}

/**
 * Entradas y salidas mensuales de un conjunto de cuentas (líquidas). Las transferencias entre
 * cuentas del mismo conjunto se excluyen: no cambian la liquidez total.
 */
export async function monthlyFlowsForAccounts(userId: string, accountIds: string[], from: Date, to: Date) {
  if (accountIds.length === 0) return [];
  const ids = Prisma.join(accountIds);
  const rows = await db.$queryRaw<{ month: string; inflow: Prisma.Decimal; outflow: Prisma.Decimal }[]>`
    SELECT month, COALESCE(SUM(v) FILTER (WHERE v > 0), 0) AS inflow, COALESCE(-SUM(v) FILTER (WHERE v < 0), 0) AS outflow FROM (
      SELECT to_char(t."date", 'YYYY-MM') AS month, ${ORIGIN_EFFECT} AS v
        FROM "Transaction" t
       WHERE t."userId" = ${userId} AND t."status" = 'CLEARED' AND t."accountId" IN (${ids})
         AND NOT (t."destinationAccountId" IS NOT NULL AND t."destinationAccountId" IN (${ids}))
         AND t."date" BETWEEN ${sqlDate(from)} AND ${sqlDate(to)}
      UNION ALL
      SELECT to_char(t."date", 'YYYY-MM'), t."amount"
        FROM "Transaction" t
       WHERE t."userId" = ${userId} AND t."status" = 'CLEARED' AND t."destinationAccountId" IN (${ids})
         AND t."accountId" NOT IN (${ids})
         AND t."date" BETWEEN ${sqlDate(from)} AND ${sqlDate(to)}
    ) e GROUP BY month ORDER BY month`;
  return rows.map((r) => ({ month: r.month, inflow: toDecimal(r.inflow), outflow: toDecimal(r.outflow) }));
}

/**
 * Efecto de los movimientos fechados ANTES de la apertura de cada cuenta (ya incluidos en su saldo
 * inicial). Se resta del saldo inicial para obtener el "saldo base efectivo":
 *   saldo(t) = saldo inicial − efecto previo a la apertura + Σ efectos(fecha ≤ t)
 */
export async function preOpeningEffects(userId: string): Promise<Map<string, AccountBalances>> {
  const rows = await db.$queryRaw<{ account_id: string; status: string; total: Prisma.Decimal }[]>`
    SELECT account_id, status, SUM(v) AS total FROM (
      SELECT t."accountId" AS account_id, t."status"::text AS status, ${ORIGIN_EFFECT} AS v
        FROM "Transaction" t JOIN "Account" a ON a."id" = t."accountId"
       WHERE t."userId" = ${userId} AND t."status" <> 'VOID' AND t."date" < a."openedOn"
      UNION ALL
      SELECT t."destinationAccountId", t."status"::text, t."amount"
        FROM "Transaction" t JOIN "Account" a ON a."id" = t."destinationAccountId"
       WHERE t."userId" = ${userId} AND t."status" <> 'VOID' AND t."date" < a."openedOn"
    ) e
    GROUP BY account_id, status`;
  const map = new Map<string, AccountBalances>();
  for (const r of rows) {
    const entry = map.get(r.account_id) ?? { cleared: ZERO, pending: ZERO };
    if (r.status === "CLEARED") entry.cleared = entry.cleared.plus(toDecimal(r.total));
    else entry.pending = entry.pending.plus(toDecimal(r.total));
    map.set(r.account_id, entry);
  }
  return map;
}
