import { Decimal, type MoneyInput, toDecimal, ZERO } from "@/lib/money";

/**
 * Reglas contables del libro mayor. Fuente única de verdad sobre cómo cada tipo de
 * movimiento afecta saldos, ingresos y gastos. La misma lógica se replica en SQL
 * (repositories/ledger.ts) y está cubierta por pruebas que comparan ambos resultados.
 */

export const TRANSACTION_TYPES = [
  "INCOME",
  "EXPENSE",
  "TRANSFER",
  "CARD_PAYMENT",
  "GOAL_CONTRIBUTION",
  "DEBT_PAYMENT",
  "ADJUSTMENT",
  "REFUND",
] as const;
export type TxType = (typeof TRANSACTION_TYPES)[number];
export type TxStatus = "PENDING" | "CLEARED" | "VOID";

/** Tipos que mueven dinero entre dos cuentas propias: nunca son ingreso ni gasto. */
export const TRANSFER_TYPES: readonly TxType[] = ["TRANSFER", "CARD_PAYMENT", "GOAL_CONTRIBUTION"];

export function requiresDestination(type: TxType): boolean {
  return TRANSFER_TYPES.includes(type);
}

/** Tipos que requieren categoría (ingresos, gastos y reembolsos). */
export function requiresCategory(type: TxType): boolean {
  return type === "INCOME" || type === "EXPENSE" || type === "REFUND";
}

export function categoryKindFor(type: TxType): "INCOME" | "EXPENSE" | null {
  if (type === "INCOME") return "INCOME";
  if (type === "EXPENSE" || type === "REFUND") return "EXPENSE";
  return null;
}

export interface LedgerEntry {
  type: TxType;
  status: TxStatus;
  amount: MoneyInput;
  accountId: string;
  destinationAccountId?: string | null;
}

/** Efecto con signo de un movimiento sobre una cuenta específica. */
export function accountEffect(tx: LedgerEntry, accountId: string): Decimal {
  if (tx.status === "VOID") return ZERO;
  const amount = toDecimal(tx.amount);
  let effect = ZERO;
  if (tx.accountId === accountId) {
    switch (tx.type) {
      case "INCOME":
      case "REFUND":
        effect = effect.plus(amount);
        break;
      case "ADJUSTMENT":
        effect = effect.plus(amount); // con signo
        break;
      case "EXPENSE":
      case "TRANSFER":
      case "CARD_PAYMENT":
      case "GOAL_CONTRIBUTION":
      case "DEBT_PAYMENT":
        effect = effect.minus(amount);
        break;
    }
  }
  if (tx.destinationAccountId === accountId && requiresDestination(tx.type)) {
    effect = effect.plus(amount);
  }
  return effect;
}

export interface LedgerEntryWithDate extends LedgerEntry {
  date?: Date;
}

/**
 * Saldo de una cuenta.
 *
 * El saldo inicial es el saldo al INICIO del día de apertura (`openedOn`): los movimientos anteriores
 * ya están incluidos en él. Por eso:
 *   saldo(t) = saldo inicial − Σ efectos(fecha < apertura) + Σ efectos(fecha ≤ t)
 * Con t ≥ apertura queda saldo inicial + movimientos desde la apertura; con t < apertura se
 * reconstruye el saldo histórico hacia atrás. Los movimientos anteriores sí cuentan como ingreso o
 * gasto de su periodo, pero nunca alteran dos veces el saldo.
 */
export function computeBalance(
  initialBalance: MoneyInput,
  accountId: string,
  transactions: Iterable<LedgerEntryWithDate>,
  options: { includePending?: boolean; openedOn?: Date; asOf?: Date } = {},
): Decimal {
  let balance = toDecimal(initialBalance);
  for (const tx of transactions) {
    if (tx.status === "PENDING" && !options.includePending) continue;
    const effect = accountEffect(tx, accountId);
    if (effect.isZero()) continue;
    const t = tx.date?.getTime();
    if (options.openedOn && t !== undefined && t < options.openedOn.getTime()) balance = balance.minus(effect);
    if (!options.asOf || t === undefined || t <= options.asOf.getTime()) balance = balance.plus(effect);
  }
  return balance;
}

export interface IncomeExpenseSummary {
  income: Decimal;
  /** Gasto bruto (EXPENSE). */
  grossExpense: Decimal;
  refunds: Decimal;
  /** Gasto neto = gasto bruto − reembolsos. */
  expense: Decimal;
  /** Ingreso − gasto neto. */
  balance: Decimal;
  extraordinaryIncome: Decimal;
}

/**
 * Ingresos y gastos de un conjunto de movimientos. Transferencias, pagos de tarjeta,
 * aportaciones a metas, abonos a capital y ajustes quedan fuera por definición.
 */
export function summarizeIncomeExpense(
  transactions: Iterable<{ type: TxType; status: TxStatus; amount: MoneyInput; isExtraordinary?: boolean }>,
): IncomeExpenseSummary {
  let income = ZERO;
  let grossExpense = ZERO;
  let refunds = ZERO;
  let extraordinaryIncome = ZERO;
  for (const tx of transactions) {
    if (tx.status !== "CLEARED") continue;
    const amount = toDecimal(tx.amount);
    if (tx.type === "INCOME") {
      income = income.plus(amount);
      if (tx.isExtraordinary) extraordinaryIncome = extraordinaryIncome.plus(amount);
    } else if (tx.type === "EXPENSE") grossExpense = grossExpense.plus(amount);
    else if (tx.type === "REFUND") refunds = refunds.plus(amount);
  }
  const expense = grossExpense.minus(refunds);
  return { income, grossExpense, refunds, expense, balance: income.minus(expense), extraordinaryIncome };
}

/** Las cuentas de tarjeta son pasivos; las demás, activos. */
export function isLiabilityAccount(type: string): boolean {
  return type === "CREDIT_CARD";
}

/** Activos líquidos: disponibles en menos de una semana sin penalización. */
export function isLiquidAccount(type: string): boolean {
  return type === "CHECKING" || type === "CASH" || type === "SAVINGS" || type === "DIGITAL";
}
