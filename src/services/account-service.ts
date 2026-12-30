import "server-only";
import { Prisma, type AccountType } from "@prisma/client";
import { db } from "@/lib/db";
import { parseISODate } from "@/lib/dates";
import { availableCredit, creditUtilization, debtFromLedgerBalance } from "@/lib/finance/credit-card";
import { isLiabilityAccount, isLiquidAccount } from "@/lib/finance/ledger";
import { Decimal, toDecimal, ZERO } from "@/lib/money";
import { netEffectsByAccount, preOpeningEffects } from "@/repositories/ledger-repository";
import { audit } from "@/services/audit-service";
import type { AccountInput } from "@/schemas/account";
import { DomainError } from "@/types/action";

export interface AccountWithBalance {
  id: string;
  name: string;
  institution: string | null;
  type: AccountType;
  color: string;
  debitLastFour: string | null;
  status: "ACTIVE" | "ARCHIVED";
  currency: string;
  openedOn: Date;
  initialBalance: Decimal;
  /**
   * Saldo base efectivo = saldo inicial − movimientos anteriores a la apertura (ya incluidos en él).
   * Es el punto de partida correcto para reconstruir saldos en cualquier fecha.
   */
  effectiveInitial: Decimal;
  /** Saldo confirmado (libro mayor). Para tarjetas, negativo = adeudo. */
  balance: Decimal;
  /** Saldo incluyendo movimientos pendientes. */
  projectedBalance: Decimal;
  isLiquid: boolean;
  isLiability: boolean;
  creditCard: null | {
    id: string;
    creditLimit: Decimal;
    available: Decimal;
    utilization: Decimal | null;
    statementDay: number;
    paymentDueDays: number;
    annualInterestRate: Decimal;
    lastFour: string | null;
  };
}

export async function listAccountsWithBalances(
  userId: string,
  options: { includeArchived?: boolean; asOf?: Date } = {},
): Promise<AccountWithBalance[]> {
  const [accounts, effects, preOpening] = await Promise.all([
    db.account.findMany({
      where: { userId, ...(options.includeArchived ? {} : { status: "ACTIVE" }) },
      include: { creditCard: true },
      orderBy: [{ status: "asc" }, { type: "asc" }, { name: "asc" }],
    }),
    netEffectsByAccount(userId, options.asOf),
    preOpeningEffects(userId),
  ]);
  return accounts.map((a) => {
    const e = effects.get(a.id) ?? { cleared: ZERO, pending: ZERO };
    const pre = preOpening.get(a.id) ?? { cleared: ZERO, pending: ZERO };
    const effectiveInitial = toDecimal(a.initialBalance).minus(pre.cleared);
    const balance = effectiveInitial.plus(e.cleared);
    return {
      id: a.id,
      name: a.name,
      institution: a.institution,
      type: a.type,
      color: a.color,
      debitLastFour: a.debitLastFour,
      status: a.status,
      currency: a.currency,
      openedOn: a.openedOn,
      initialBalance: toDecimal(a.initialBalance),
      effectiveInitial,
      balance,
      // Los pendientes anteriores a la apertura también se consideran ya incluidos en el saldo inicial.
      projectedBalance: balance.plus(e.pending).minus(pre.pending),
      isLiquid: isLiquidAccount(a.type),
      isLiability: isLiabilityAccount(a.type),
      creditCard: a.creditCard
        ? {
            id: a.creditCard.id,
            creditLimit: toDecimal(a.creditCard.creditLimit),
            available: availableCredit(a.creditCard.creditLimit, balance),
            utilization: creditUtilization(a.creditCard.creditLimit, balance),
            statementDay: a.creditCard.statementDay,
            paymentDueDays: a.creditCard.paymentDueDays,
            annualInterestRate: toDecimal(a.creditCard.annualInterestRate),
            lastFour: a.creditCard.lastFour,
          }
        : null,
    };
  });
}

export async function getAccount(userId: string, accountId: string) {
  const accounts = await listAccountsWithBalances(userId, { includeArchived: true });
  return accounts.find((a) => a.id === accountId) ?? null;
}

export interface BalanceSheet {
  liquidAssets: Decimal;
  investmentAssets: Decimal;
  totalAssets: Decimal;
  creditCardDebt: Decimal;
  loanDebt: Decimal;
  totalLiabilities: Decimal;
  netWorth: Decimal;
}

/** Balance general: activos y pasivos al día (o a una fecha). */
export async function balanceSheet(userId: string, asOf?: Date): Promise<BalanceSheet> {
  const [accounts, debts] = await Promise.all([
    listAccountsWithBalances(userId, { includeArchived: true, asOf }),
    outstandingDebts(userId, asOf),
  ]);
  let liquidAssets = ZERO;
  let investmentAssets = ZERO;
  let creditCardDebt = ZERO;
  for (const a of accounts) {
    if (a.isLiability) {
      creditCardDebt = creditCardDebt.plus(debtFromLedgerBalance(a.balance));
      // Un saldo a favor en tarjeta es un activo.
      if (a.balance.greaterThan(0)) liquidAssets = liquidAssets.plus(a.balance);
    } else if (a.isLiquid) liquidAssets = liquidAssets.plus(a.balance);
    else investmentAssets = investmentAssets.plus(a.balance);
  }
  const loanDebt = debts.reduce((acc, d) => acc.plus(d.outstanding), ZERO);
  const totalAssets = liquidAssets.plus(investmentAssets);
  const totalLiabilities = creditCardDebt.plus(loanDebt);
  return { liquidAssets, investmentAssets, totalAssets, creditCardDebt, loanDebt, totalLiabilities, netWorth: totalAssets.minus(totalLiabilities) };
}

/** Saldo insoluto de cada deuda = monto original − capital pagado. */
export async function outstandingDebts(userId: string, asOf?: Date) {
  const debts = await db.debt.findMany({
    where: { userId, ...(asOf ? { startDate: { lte: asOf } } : {}) },
    select: { id: true, name: true, originalAmount: true, status: true },
  });
  if (debts.length === 0) return [];
  const rows = await db.debtPayment.groupBy({
    by: ["debtId"],
    where: { userId, ...(asOf ? { date: { lte: asOf } } : {}) },
    _sum: { principal: true },
  });
  const paid = new Map(rows.map((r) => [r.debtId, toDecimal(r._sum.principal)]));
  return debts.map((d) => ({
    ...d,
    outstanding: Decimal.max(toDecimal(d.originalAmount).minus(paid.get(d.id) ?? ZERO), ZERO),
  }));
}

async function assertUniqueName(userId: string, name: string, exceptId?: string) {
  const existing = await db.account.findFirst({ where: { userId, name, NOT: exceptId ? { id: exceptId } : undefined } });
  if (existing) throw new DomainError("Ya tienes una cuenta con ese nombre");
}

function storedInitialBalance(input: AccountInput): Prisma.Decimal {
  const value = new Prisma.Decimal(input.initialBalance);
  // En tarjetas el usuario captura el adeudo como positivo; en el libro es un pasivo (negativo).
  return input.type === "CREDIT_CARD" ? value.abs().negated() : value;
}

export async function createAccount(userId: string, input: AccountInput) {
  await assertUniqueName(userId, input.name);
  const account = await db.account.create({
    data: {
      userId,
      name: input.name,
      institution: input.institution,
      type: input.type,
      initialBalance: storedInitialBalance(input),
      openedOn: parseISODate(input.openedOn),
      color: input.color,
      debitLastFour: input.type === "CREDIT_CARD" ? null : input.debitLastFour,
      creditCard:
        input.type === "CREDIT_CARD" && input.creditCard
          ? {
              create: {
                userId,
                creditLimit: new Prisma.Decimal(input.creditCard.creditLimit),
                statementDay: input.creditCard.statementDay,
                paymentDueDays: input.creditCard.paymentDueDays,
                annualInterestRate: new Prisma.Decimal(input.creditCard.annualInterestRate),
                lastFour: input.creditCard.lastFour,
              },
            }
          : undefined,
    },
  });
  await audit({ userId, action: "create", entity: "Account", entityId: account.id, metadata: { type: input.type } });
  return account;
}

export async function updateAccount(userId: string, accountId: string, input: AccountInput) {
  const current = await db.account.findFirst({ where: { id: accountId, userId }, include: { creditCard: true } });
  if (!current) throw new DomainError("Cuenta no encontrada");
  if (current.type !== input.type) {
    const used = await db.transaction.count({ where: { userId, OR: [{ accountId }, { destinationAccountId: accountId }] } });
    if (used > 0 && (current.type === "CREDIT_CARD" || input.type === "CREDIT_CARD")) {
      throw new DomainError("No se puede convertir entre tarjeta de crédito y otra cuenta con movimientos registrados");
    }
  }
  await assertUniqueName(userId, input.name, accountId);
  await db.$transaction(async (tx) => {
    await tx.account.update({
      where: { id: accountId },
      data: {
        name: input.name,
        institution: input.institution,
        type: input.type,
        initialBalance: storedInitialBalance(input),
        openedOn: parseISODate(input.openedOn),
        color: input.color,
        debitLastFour: input.type === "CREDIT_CARD" ? null : input.debitLastFour,
      },
    });
    if (input.type === "CREDIT_CARD" && input.creditCard) {
      const data = {
        creditLimit: new Prisma.Decimal(input.creditCard.creditLimit),
        statementDay: input.creditCard.statementDay,
        paymentDueDays: input.creditCard.paymentDueDays,
        annualInterestRate: new Prisma.Decimal(input.creditCard.annualInterestRate),
        lastFour: input.creditCard.lastFour,
      };
      await tx.creditCard.upsert({ where: { accountId }, create: { ...data, userId, accountId }, update: data });
    } else if (current.creditCard) {
      await tx.creditCard.delete({ where: { accountId } });
    }
  });
  await audit({ userId, action: "update", entity: "Account", entityId: accountId });
}

export async function setAccountStatus(userId: string, accountId: string, status: "ACTIVE" | "ARCHIVED") {
  const res = await db.account.updateMany({ where: { id: accountId, userId }, data: { status } });
  if (res.count === 0) throw new DomainError("Cuenta no encontrada");
  await audit({ userId, action: "update", entity: "Account", entityId: accountId, metadata: { status } });
}

/** Sólo se eliminan cuentas sin movimientos; con historial deben archivarse (integridad del libro). */
export async function deleteAccount(userId: string, accountId: string) {
  const account = await db.account.findFirst({ where: { id: accountId, userId } });
  if (!account) throw new DomainError("Cuenta no encontrada");
  const used = await db.transaction.count({ where: { userId, OR: [{ accountId }, { destinationAccountId: accountId }] } });
  if (used > 0) throw new DomainError(`La cuenta tiene ${used} movimientos. Archívala para conservar el historial.`);
  await db.account.delete({ where: { id: accountId } });
  await audit({ userId, action: "delete", entity: "Account", entityId: accountId });
}
