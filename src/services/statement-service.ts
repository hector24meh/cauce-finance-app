import "server-only";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { INTEREST_CATEGORY_NAME } from "@/config/default-categories";
import { db } from "@/lib/db";
import { addDays, diffDays, parseISODate, toISODate } from "@/lib/dates";
import { isSamePerson } from "@/lib/email/parse-notification";
import { merchantKey } from "@/lib/finance/analytics";
import { accountEffect, type TxType } from "@/lib/finance/ledger";
import { suggestCategory } from "@/lib/import";
import { toDecimal, ZERO } from "@/lib/money";
import type { MovementKind, ParsedStatement, StatementMovement } from "@/lib/statements";
import { listAccountsWithBalances } from "@/services/account-service";
import { audit } from "@/services/audit-service";
import { refreshComputedStatements } from "@/services/credit-card-service";
import { createTransaction } from "@/services/transaction-service";
import { DomainError } from "@/types/action";

export const MAX_STATEMENT_BYTES = 10 * 1024 * 1024;

export const fileHash = (bytes: ArrayBuffer | Uint8Array) => createHash("sha256").update(new Uint8Array(bytes as ArrayBuffer)).digest("hex");

export type StatementRowType = "EXPENSE" | "INCOME" | "REFUND" | "TRANSFER" | "CARD_PAYMENT";

/** Un renglón propuesto: crear un movimiento, confirmar uno pendiente que coincide, u omitir. */
export interface StatementRow {
  key: string;
  source: "movement" | "plan";
  date: string;
  description: string;
  detail: string | null;
  amount: string;
  direction: "debit" | "credit";
  kind: MovementKind | "installment_plan";
  action: "create" | "confirm" | "skip";
  skipReason: string | null;
  type: StatementRowType;
  categoryId: string | null;
  subcategoryId: string | null;
  /** Cuenta contraria en transferencias y pagos de tarjeta. */
  otherAccountId: string | null;
  installmentMonths: number | null;
  /** Para planes: mensualidad actual (n de `installmentMonths`), mensualidad y saldo restante según el banco. */
  plan: { current: number; monthly: string; remaining: string } | null;
  isExtraordinary: boolean;
  match: { id: string; date: string; description: string; status: string } | null;
}

export interface CardUpdateSuggestion {
  field: "statementDay" | "paymentDueDays" | "creditLimit" | "annualInterestRate";
  label: string;
  current: string;
  proposed: string;
  /** Activada por omisión: corte y plazo siempre; límite y tasa sólo si es el estado de cuenta más reciente. */
  recommended: boolean;
}

export interface StatementPreview {
  fileHash: string;
  fileName: string;
  statement: Omit<ParsedStatement, "movements" | "installmentPlans">;
  accountId: string | null;
  rows: StatementRow[];
  cardUpdates: CardUpdateSuggestion[];
  alreadyImported: { batchId: string; createdAt: string } | null;
  /** Saldo al corte según Cauce (antes de importar) y según el banco, con el mismo signo que el libro mayor. */
  reconciliation: { bank: string; cauceBefore: string | null } | null;
}

type AccountRef = { id: string; name: string; type: string; institution: string | null; debitLastFour: string | null; creditCard: { lastFour: string | null } | null };

function accountsByInstitution(accounts: AccountRef[], institution: string | null, kind: "card" | "cash", except?: string | null): AccountRef[] {
  if (!institution) return [];
  const word = institution.split(/\s+/)[0].toLowerCase();
  return accounts.filter(
    (a) => a.id !== except && (kind === "card" ? a.type === "CREDIT_CARD" : a.type !== "CREDIT_CARD") && [a.institution, a.name].some((v) => v?.toLowerCase().split(/\s+/).includes(word)),
  );
}

/** Cuenta que corresponde al estado de cuenta: por terminación y, si no, por institución. */
function suggestStatementAccount(accounts: AccountRef[], s: ParsedStatement): string | null {
  const card = s.kind === "CREDIT_CARD";
  if (s.lastFour) {
    const byNumber = accounts.find((a) => (card ? a.creditCard?.lastFour === s.lastFour : a.debitLastFour === s.lastFour && a.type !== "CREDIT_CARD"));
    if (byNumber) return byNumber.id;
  }
  const byBank = accountsByInstitution(accounts, s.bank, card ? "card" : "cash");
  return byBank.length === 1 ? byBank[0].id : null;
}

/** Analiza el estado de cuenta contra los datos del usuario. No escribe nada. */
export async function analyzeStatement(userId: string, parsed: ParsedStatement, meta: { fileHash: string; fileName: string; accountId?: string | null }): Promise<StatementPreview> {
  const [user, accounts, categories, history] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } }),
    db.account.findMany({ where: { userId, status: "ACTIVE" }, select: { id: true, name: true, type: true, institution: true, debitLastFour: true, creditCard: { select: { lastFour: true, statementDay: true, paymentDueDays: true, creditLimit: true, annualInterestRate: true } } } }),
    db.category.findMany({ where: { userId, archived: false }, select: { id: true, name: true, kind: true, subcategories: { where: { archived: false }, select: { id: true, name: true } } } }),
    db.transaction.findMany({ where: { userId, categoryId: { not: null }, type: { in: ["INCOME", "EXPENSE"] } }, select: { description: true, categoryId: true, type: true }, orderBy: { date: "desc" }, take: 3000 }),
  ]);
  const accountId = meta.accountId && accounts.some((a) => a.id === meta.accountId) ? meta.accountId : suggestStatementAccount(accounts, parsed);
  const account = accounts.find((a) => a.id === accountId) ?? null;
  const historyMap = new Map<string, string>();
  for (const h of history) {
    const k = `${h.type}:${merchantKey(h.description)}`;
    if (!historyMap.has(k)) historyMap.set(k, h.categoryId!);
  }
  const byName = (kind: "INCOME" | "EXPENSE", re: RegExp) => categories.find((c) => c.kind === kind && re.test(c.name)) ?? null;
  const salary = byName("INCOME", /salario|n[oó]mina|sueldo/i);
  const otherIncome = byName("INCOME", /otros ingresos/i);
  const interest = categories.find((c) => c.name === INTEREST_CATEGORY_NAME) ?? null;
  const cash = accounts.filter((a) => a.type === "CASH");
  const isCard = parsed.kind === "CREDIT_CARD";

  const self = (m: StatementMovement) => !!m.counterparty && isSamePerson(m.counterparty, parsed.holderName, user.name);
  const ownAccount = (m: StatementMovement) => {
    const candidates = accountsByInstitution(accounts, m.counterpartyBank, "cash", accountId);
    return candidates.length === 1 ? candidates[0].id : null;
  };
  // Cuenta desde la que se suele pagar esta tarjeta (último pago registrado).
  const lastPayment = account && isCard
    ? await db.transaction.findFirst({ where: { userId, type: "CARD_PAYMENT", destinationAccountId: account.id }, orderBy: { date: "desc" }, select: { accountId: true } })
    : null;

  const fallbackExpense = byName("EXPENSE", /^otros$/i);
  /**
   * Categoría sugerida: primero tu historial y las palabras clave; después la categoría que reporta el
   * banco (menos confiable: Nu llama "Servicio" a Amazon); si nada coincide, "Otros" para revisar.
   */
  const category = (description: string, type: "INCOME" | "EXPENSE", hint: string | null, detail?: string | null) => {
    const text = [description, detail].filter(Boolean).join(" ");
    const own = suggestCategory({ description: text, type, categoryHint: null }, categories, historyMap).categoryId;
    if (own) return own;
    const fromBank = hint ? suggestCategory({ description: "", type, categoryHint: hint }, categories, new Map()).categoryId : null;
    return fromBank ?? (type === "INCOME" ? otherIncome?.id : fallbackExpense?.id) ?? null;
  };

  const rows: StatementRow[] = [];
  const base = { detail: null, skipReason: null, categoryId: null, subcategoryId: null, otherAccountId: null, installmentMonths: null, plan: null, isExtraordinary: false, match: null };
  parsed.movements.forEach((m, i) => {
    const row: StatementRow = { ...base, key: `m${i}`, source: "movement", date: m.date, description: m.description, detail: m.detail, amount: m.amount, direction: m.direction, kind: m.kind, action: "create", type: m.direction === "debit" ? "EXPENSE" : "INCOME" };
    switch (m.kind) {
      case "installment":
        Object.assign(row, { action: "skip", skipReason: `Mensualidad ${m.installment!.number}/${m.installment!.of}: se registra con su compra a meses`, type: "EXPENSE" });
        break;
      case "card_payment":
        Object.assign(row, { type: "CARD_PAYMENT", otherAccountId: lastPayment?.accountId ?? accountsByInstitution(accounts, parsed.bank, "cash")[0]?.id ?? null });
        break;
      case "refund":
        Object.assign(row, { type: "REFUND", categoryId: category(m.description, "EXPENSE", m.categoryHint) });
        break;
      case "fee":
        Object.assign(row, { type: "EXPENSE", categoryId: interest?.id ?? category(m.description, "EXPENSE", m.categoryHint) });
        break;
      case "payroll": {
        const sub = salary?.subcategories.find((s) => (m.extraordinary ? /aguinaldo|bono/i : /n[oó]mina|sueldo/i).test(s.name));
        Object.assign(row, { type: "INCOME", categoryId: salary?.id ?? null, subcategoryId: sub?.id ?? null, isExtraordinary: m.extraordinary });
        break;
      }
      case "transfer_out":
      case "transfer_in": {
        const other = self(m) ? ownAccount(m) : null;
        if (other) Object.assign(row, { type: "TRANSFER", otherAccountId: other });
        else if (m.kind === "transfer_out") Object.assign(row, { type: "EXPENSE", categoryId: category(m.description, "EXPENSE", null, m.detail) });
        else Object.assign(row, { type: "INCOME", categoryId: category(m.description, "INCOME", null) ?? otherIncome?.id ?? null });
        break;
      }
      case "cash_withdrawal":
        if (cash.length === 1 && !isCard) Object.assign(row, { type: "TRANSFER", otherAccountId: cash[0].id });
        else Object.assign(row, { type: "EXPENSE", categoryId: category(m.description, "EXPENSE", null) });
        break;
      default:
        if (m.direction === "debit") Object.assign(row, { type: "EXPENSE", categoryId: category(m.description, "EXPENSE", m.categoryHint, m.detail) });
        else Object.assign(row, { type: isCard ? "REFUND" : "INCOME", categoryId: isCard ? category(m.description, "EXPENSE", m.categoryHint) : category(m.description, "INCOME", null) ?? otherIncome?.id ?? null });
    }
    rows.push(row);
  });

  // Cada compra a meses se registra una sola vez por su monto total; Cauce programa las mensualidades.
  parsed.installmentPlans.forEach((p, i) => {
    const hint = parsed.movements.find((m) => m.kind === "installment" && m.date === p.date && m.amount === p.monthly)?.categoryHint ?? null;
    rows.push({
      ...base,
      key: `p${i}`,
      source: "plan",
      date: p.date,
      description: `${p.description} (${p.of} meses)`,
      amount: p.originalAmount,
      direction: "debit",
      kind: "installment_plan",
      action: "create",
      type: "EXPENSE",
      categoryId: category(p.description, "EXPENSE", hint),
      installmentMonths: p.of,
      plan: { current: p.current, monthly: p.monthly, remaining: p.remaining },
      detail: `Mensualidad ${p.current} de ${p.of} por ${p.monthly}; restan ${p.remaining}${Number(p.annualRate) > 0 ? ` · tasa ${p.annualRate}%` : ""}`,
    });
  });

  if (account) await matchExisting(userId, account.id, rows);

  // Sugerencias para la configuración de la tarjeta.
  const cardUpdates: CardUpdateSuggestion[] = [];
  if (account?.creditCard && parsed.card) {
    const cc = account.creditCard as unknown as { statementDay: number; paymentDueDays: number; creditLimit: Prisma.Decimal; annualInterestRate: Prisma.Decimal };
    const newer = await db.importBatch.findFirst({ where: { userId, accountId: account.id, kind: "STATEMENT", periodEnd: { gt: parseISODate(parsed.periodEnd) } }, select: { id: true } });
    const recent = !newer && diffDays(parseISODate(parsed.periodEnd), new Date()) <= 62;
    const day = Number(parsed.periodEnd.slice(8, 10));
    if (day !== cc.statementDay) cardUpdates.push({ field: "statementDay", label: "Día de corte", current: String(cc.statementDay), proposed: String(day), recommended: true });
    if (parsed.dueDate) {
      const due = diffDays(parseISODate(parsed.periodEnd), parseISODate(parsed.dueDate));
      if (due !== cc.paymentDueDays) cardUpdates.push({ field: "paymentDueDays", label: "Días para pagar después del corte", current: String(cc.paymentDueDays), proposed: String(due), recommended: true });
    }
    if (parsed.card.creditLimit && !toDecimal(parsed.card.creditLimit).equals(cc.creditLimit.toString())) {
      cardUpdates.push({ field: "creditLimit", label: "Límite de crédito", current: cc.creditLimit.toFixed(2), proposed: parsed.card.creditLimit, recommended: recent });
    }
    if (parsed.card.annualRate && !toDecimal(parsed.card.annualRate).equals(cc.annualInterestRate.toString())) {
      cardUpdates.push({ field: "annualInterestRate", label: "Tasa de interés anual (%)", current: cc.annualInterestRate.toFixed(2), proposed: toDecimal(parsed.card.annualRate).toFixed(2), recommended: recent });
    }
  }

  const already = await db.importBatch.findFirst({
    where: { userId, kind: "STATEMENT", OR: [{ fileHash: meta.fileHash }, ...(account ? [{ accountId: account.id, periodEnd: parseISODate(parsed.periodEnd) }] : [])] },
    select: { id: true, createdAt: true },
  });

  let reconciliation: StatementPreview["reconciliation"] = null;
  if (account) {
    const [atCut] = (await listAccountsWithBalances(userId, { asOf: parseISODate(parsed.periodEnd) })).filter((a) => a.id === account.id);
    reconciliation = { bank: isCard ? toDecimal(parsed.closingBalance).negated().toFixed(2) : parsed.closingBalance, cauceBefore: atCut ? atCut.balance.toFixed(2) : null };
  }

  const statement: StatementPreview["statement"] = { ...parsed };
  delete (statement as Partial<ParsedStatement>).movements;
  delete (statement as Partial<ParsedStatement>).installmentPlans;
  return { fileHash: meta.fileHash, fileName: meta.fileName, statement, accountId, rows, cardUpdates, alreadyImported: already ? { batchId: already.id, createdAt: already.createdAt.toISOString() } : null, reconciliation };
}

/**
 * Concilia con lo ya registrado (por correo, a mano o en otro estado de cuenta): mismo monto exacto,
 * misma cuenta y fecha a ±4 días. Un pendiente que coincide se propone confirmar; uno confirmado, omitir.
 */
async function matchExisting(userId: string, accountId: string, rows: StatementRow[]) {
  const dates = rows.map((r) => r.date).sort();
  if (!dates.length) return;
  const existing = await db.transaction.findMany({
    where: {
      userId,
      status: { not: "VOID" },
      OR: [{ accountId }, { destinationAccountId: accountId }],
      date: { gte: addDays(parseISODate(dates[0]), -4), lte: addDays(parseISODate(dates.at(-1)!), 4) },
    },
    select: { id: true, date: true, description: true, amount: true, status: true, type: true, accountId: true, destinationAccountId: true },
  });
  const used = new Set<string>();
  for (const row of rows) {
    if (row.action === "skip") continue;
    // Lado de la cuenta del estado de cuenta: los cargos salen de ella; los abonos entran.
    const candidates = existing
      .filter((e) => !used.has(e.id) && toDecimal(e.amount.toString()).abs().equals(row.amount))
      .filter((e) => {
        const effect = accountEffect({ type: e.type, status: "CLEARED", amount: e.amount.toString(), accountId: e.accountId, destinationAccountId: e.destinationAccountId }, accountId);
        return row.direction === "debit" ? effect.isNegative() : effect.isPositive();
      })
      .map((e) => ({ e, distance: Math.abs(diffDays(e.date, parseISODate(row.date))) }))
      .filter((c) => c.distance <= 4)
      .sort((a, b) => a.distance - b.distance);
    const best = candidates[0]?.e;
    if (!best) continue;
    used.add(best.id);
    row.match = { id: best.id, date: toISODate(best.date), description: best.description, status: best.status };
    if (best.status === "PENDING") row.action = "confirm";
    else Object.assign(row, { action: "skip", skipReason: "Ya está registrado en Cauce" });
  }
}

export interface CommitStatementInput {
  fileHash: string;
  fileName: string;
  accountId: string;
  statement: Pick<ParsedStatement, "bank" | "kind" | "periodStart" | "periodEnd" | "dueDate" | "openingBalance" | "closingBalance"> & { card: ParsedStatement["card"] };
  rows: (Pick<StatementRow, "action" | "type" | "date" | "description" | "detail" | "amount" | "direction" | "categoryId" | "subcategoryId" | "otherAccountId" | "installmentMonths" | "isExtraordinary"> & { matchId: string | null })[];
  cardUpdates: { field: CardUpdateSuggestion["field"]; value: string }[];
}

/** Registra el estado de cuenta: movimientos nuevos, confirmación de pendientes, planes a meses y corte. */
export async function commitStatement(userId: string, input: CommitStatementInput) {
  const account = await db.account.findFirst({ where: { id: input.accountId, userId }, include: { creditCard: true } });
  if (!account) throw new DomainError("Cuenta no encontrada");
  if (account.status !== "ACTIVE") throw new DomainError("La cuenta está archivada");
  const isCard = input.statement.kind === "CREDIT_CARD";
  if (isCard !== (account.type === "CREDIT_CARD")) throw new DomainError(isCard ? "Elige una tarjeta de crédito para este estado de cuenta" : "Elige una cuenta de débito para este estado de cuenta");
  const periodEnd = parseISODate(input.statement.periodEnd);
  const duplicate = await db.importBatch.findFirst({ where: { userId, kind: "STATEMENT", OR: [{ fileHash: input.fileHash }, { accountId: account.id, periodEnd }] }, select: { id: true } });
  if (duplicate) throw new DomainError("Este estado de cuenta ya se importó. Deshaz la importación anterior si quieres repetirla.");

  // La configuración de la tarjeta va primero: el día de corte define cuándo vence cada mensualidad.
  if (account.creditCard && input.cardUpdates.length) {
    const data: Prisma.CreditCardUpdateInput = {};
    for (const u of input.cardUpdates) {
      if (u.field === "statementDay") data.statementDay = Math.min(31, Math.max(1, Number(u.value)));
      if (u.field === "paymentDueDays") data.paymentDueDays = Math.min(60, Math.max(1, Number(u.value)));
      if (u.field === "creditLimit") data.creditLimit = new Prisma.Decimal(u.value);
      if (u.field === "annualInterestRate") data.annualInterestRate = new Prisma.Decimal(u.value);
    }
    await db.creditCard.update({ where: { id: account.creditCard.id }, data });
  }

  const batch = await db.importBatch.create({
    data: {
      userId,
      accountId: account.id,
      fileName: input.fileName.slice(0, 255),
      rowCount: input.rows.length,
      importedCount: 0,
      skippedCount: input.rows.length,
      kind: "STATEMENT",
      bank: input.statement.bank.slice(0, 40),
      periodStart: parseISODate(input.statement.periodStart),
      periodEnd,
      openingBalance: new Prisma.Decimal(input.statement.openingBalance),
      closingBalance: new Prisma.Decimal(input.statement.closingBalance),
      fileHash: input.fileHash,
    },
  });

  const label = `Estado de cuenta ${input.statement.bank} ${input.statement.periodStart} a ${input.statement.periodEnd}`;
  let created = 0;
  const confirmed: string[] = [];
  const failures: { description: string; error: string }[] = [];
  for (const row of input.rows) {
    try {
      if (row.action === "confirm" && row.matchId) {
        const res = await db.transaction.updateMany({ where: { id: row.matchId, userId, status: "PENDING" }, data: { status: "CLEARED" } });
        if (res.count) confirmed.push(row.matchId);
        continue;
      }
      if (row.action !== "create") continue;
      const isTransfer = row.type === "TRANSFER" || row.type === "CARD_PAYMENT";
      // Abonos de transferencias: el dinero entra desde la otra cuenta.
      const incoming = isTransfer && row.direction === "credit";
      await createTransaction(
        userId,
        {
          date: row.date,
          description: row.description,
          amount: row.amount,
          type: row.type as TxType,
          status: "CLEARED",
          accountId: incoming ? row.otherAccountId! : account.id,
          destinationAccountId: isTransfer ? (incoming ? account.id : row.otherAccountId) : null,
          categoryId: isTransfer ? null : row.categoryId,
          subcategoryId: isTransfer ? null : row.subcategoryId,
          paymentMethod: isTransfer ? "TRANSFER" : isCard ? "CREDIT_CARD" : "DEBIT_CARD",
          notes: [label, row.detail].filter(Boolean).join(" · ").slice(0, 1000),
          isExtraordinary: row.type === "INCOME" && row.isExtraordinary,
          goalId: null,
          installmentMonths: isCard && row.type === "EXPENSE" && row.installmentMonths && row.installmentMonths >= 2 ? row.installmentMonths : null,
          force: true,
        },
        { importBatchId: batch.id },
      );
      created++;
    } catch (error) {
      failures.push({ description: row.description, error: error instanceof DomainError ? error.message : "Error inesperado" });
    }
  }

  // Corte de la tarjeta con los datos del banco (reemplaza el calculado del mismo periodo).
  if (account.creditCard && input.statement.card && input.statement.dueDate) {
    const c = input.statement.card;
    await db.creditCardStatement.deleteMany({ where: { creditCardId: account.creditCard.id, importBatchId: null, periodEnd: { gte: addDays(periodEnd, -7), lte: addDays(periodEnd, 7) } } });
    await db.creditCardStatement.create({
      data: {
        userId,
        creditCardId: account.creditCard.id,
        importBatchId: batch.id,
        periodStart: parseISODate(input.statement.periodStart),
        periodEnd,
        dueDate: parseISODate(input.statement.dueDate),
        closingBalance: new Prisma.Decimal(input.statement.closingBalance),
        purchases: new Prisma.Decimal(c.purchases),
        payments: new Prisma.Decimal(c.payments),
        noInterestPayment: new Prisma.Decimal(c.noInterestPayment),
        minimumPayment: new Prisma.Decimal(c.minimumPayment),
      },
    });
  }

  await db.importBatch.update({ where: { id: batch.id }, data: { importedCount: created + confirmed.length, skippedCount: input.rows.length - created - confirmed.length, confirmedTransactionIds: confirmed } });
  // Cortes calculados posteriores (de esta tarjeta o de las tarjetas pagadas desde esta cuenta).
  const touched = [account.id, ...input.rows.filter((r) => r.action === "create" && r.otherAccountId).map((r) => r.otherAccountId!)];
  const earliest = input.rows.map((r) => r.date).sort()[0] ?? input.statement.periodStart;
  await refreshComputedStatements(userId, [...new Set(touched)], parseISODate(earliest < input.statement.periodStart ? earliest : input.statement.periodStart));
  await audit({ userId, action: "import", entity: "ImportBatch", entityId: batch.id, metadata: { kind: "STATEMENT", bank: input.statement.bank, created, confirmed: confirmed.length, failed: failures.length } });
  return { batchId: batch.id, created, confirmed: confirmed.length, failures };
}

/** Efecto neto en la cuenta de los renglones que se crearían o confirmarían (para la conciliación). */
export function netEffectOf(rows: Pick<StatementRow, "action" | "type" | "amount" | "direction">[], accountId: string): string {
  let total = ZERO;
  for (const r of rows) {
    if (r.action === "skip") continue;
    const isTransfer = r.type === "TRANSFER" || r.type === "CARD_PAYMENT";
    const incoming = isTransfer && r.direction === "credit";
    total = total.plus(
      accountEffect({ type: r.type as TxType, status: "CLEARED", amount: r.amount, accountId: incoming ? "other" : accountId, destinationAccountId: isTransfer ? (incoming ? accountId : "other") : null }, accountId),
    );
  }
  return total.toFixed(2);
}
