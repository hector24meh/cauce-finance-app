import { toDecimal } from "@/lib/money";

/**
 * Estado de cuenta leído de un PDF bancario, en un formato común a todos los bancos.
 * Los importes son textos con dos decimales y siempre positivos; el sentido lo da `direction`.
 */
export type StatementKind = "CREDIT_CARD" | "DEPOSIT";

export type MovementKind =
  | "purchase" // compra o cargo de un comercio
  | "installment" // mensualidad de una compra a meses (ya representada por su plan)
  | "card_payment" // pago a la tarjeta
  | "refund" // abono o devolución
  | "transfer_out" // transferencia enviada
  | "transfer_in" // transferencia recibida
  | "payroll" // depósito de nómina
  | "cash_withdrawal" // retiro de efectivo
  | "fee" // comisión, interés o IVA
  | "other";

export interface StatementMovement {
  /** Fecha real de la operación (ISO). */
  date: string;
  description: string;
  /** Detalle adicional (concepto, referencia), sin números de cuenta. */
  detail: string | null;
  amount: string;
  direction: "debit" | "credit";
  kind: MovementKind;
  /** Categoría que reporta el banco (p. ej. "Servicio" en Nu), como pista. */
  categoryHint: string | null;
  counterparty: string | null;
  counterpartyBank: string | null;
  /** Para mensualidades: "3/12". */
  installment: { number: number; of: number } | null;
  /** Ingreso extraordinario (aguinaldo, PTU). */
  extraordinary: boolean;
}

export interface InstallmentPlanLine {
  /** Fecha de la compra original (ISO). */
  date: string;
  description: string;
  originalAmount: string;
  annualRate: string;
  /** Mensualidad que se cobra en este periodo (n de `of`). */
  current: number;
  of: number;
  monthly: string;
  /** Saldo pendiente después de esta mensualidad. */
  remaining: string;
}

export interface CardSummary {
  creditLimit: string | null;
  available: string | null;
  /** Saldo total del periodo: lo que se debe pagar para no generar intereses. */
  periodBalance: string;
  noInterestPayment: string;
  /** Pago mínimo incluyendo mensualidades a meses. */
  minimumPayment: string;
  /** Saldo pendiente de compras a meses, después de las mensualidades del periodo. */
  pendingInstallments: string;
  interest: string;
  fees: string;
  annualRate: string | null;
  purchases: string;
  payments: string;
}

export interface ParsedStatement {
  bank: string;
  /** Moneda del estado de cuenta (ISO 4217). Sólo se importan estados en MXN. */
  currency: string;
  product: string;
  kind: StatementKind;
  holderName: string | null;
  /** Terminación de la cuenta o tarjeta (sólo 4 dígitos). */
  lastFour: string | null;
  periodStart: string;
  periodEnd: string;
  dueDate: string | null;
  /** Débito: saldo anterior y final. Tarjeta: deuda total al inicio y al corte (incluye meses pendientes). */
  openingBalance: string;
  closingBalance: string;
  /** Totales impresos por el banco, para verificar la lectura. */
  reported: { credits: string; debits: string; creditCount: number | null; debitCount: number | null };
  movements: StatementMovement[];
  installmentPlans: InstallmentPlanLine[];
  card: CardSummary | null;
  /** Diferencias entre lo leído y los totales del banco (vacío si todo cuadra). */
  warnings: string[];
}

const MONTHS: Record<string, number> = { ENE: 1, FEB: 2, MAR: 3, ABR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, SEP: 9, SET: 9, OCT: 10, NOV: 11, DIC: 12 };

export function monthNumber(abbr: string): number | null {
  return MONTHS[abbr.slice(0, 3).toUpperCase().normalize("NFD").replace(/\p{M}/gu, "")] ?? null;
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export function isoDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? iso(y, m, d) : null;
}

/** Fecha sin año ("21 DIC"): se toma la más reciente que no sea posterior al corte (con 5 días de margen). */
export function inferYear(day: number, month: number, periodEnd: string): string | null {
  const endYear = Number(periodEnd.slice(0, 4));
  const limit = new Date(`${periodEnd}T00:00:00Z`).getTime() + 5 * 86_400_000;
  for (const y of [endYear, endYear - 1, endYear - 2, endYear - 3, endYear - 4]) {
    const candidate = isoDate(y, month, day);
    if (candidate && new Date(`${candidate}T00:00:00Z`).getTime() <= limit) return candidate;
  }
  return null;
}

/** "$1,234.56", "- $1,234.56", "1,234.56" → "1234.56" (sin signo). */
export function parseAmount(text: string): string | null {
  const m = /\$?\s*([\d,]+(?:\.\d{1,2})?)/.exec(text);
  if (!m) return null;
  const n = m[1].replace(/,/g, "");
  return /^\d+(\.\d+)?$/.test(n) ? toDecimal(n).toFixed(2) : null;
}

export const isNegativeAmount = (text: string) => /^-\s*\$?/.test(text.trim());

/** Suma de importes. */
export function sum(values: string[]): string {
  return values.reduce((acc, v) => acc.plus(v), toDecimal(0)).toFixed(2);
}

/** Quita números largos (cuentas, referencias, autorizaciones) de un texto. */
export function stripNumbers(text: string): string {
  return text.replace(/\*{2,}\d*/g, " ").replace(/\b[A-Z]*\d{5,}[A-Z0-9]*\b/g, " ").replace(/\d{5,}/g, " ").replace(/\s+/g, " ").trim();
}

/** Primeros caracteres en mayúscula para nombres ("MARIA LOPEZ" → "Maria Lopez"). */
export function titleCase(text: string): string {
  return text.toLowerCase().replace(/(^|[\s.'-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}
