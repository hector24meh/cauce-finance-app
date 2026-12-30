import { findFrom } from "./pdf";
import { toDecimal } from "@/lib/money";
import type { PdfLine } from "./pdf";
import {
  type CardSummary,
  type InstallmentPlanLine,
  inferYear,
  isNegativeAmount,
  isoDate,
  monthNumber,
  type MovementKind,
  type ParsedStatement,
  parseAmount,
  type StatementMovement,
  sum,
} from "./types";

/** Estado de cuenta de la Tarjeta de Crédito Nu (Nu México). */
export function isNuCredit(text: string): boolean {
  return /Nu M[eé]xico Financiera|Tarjeta de Cr[eé]dito Nu/i.test(text) && /Fecha de corte/i.test(text) && /TRANSACCIONES/.test(text);
}

const DATE_DMY = /(\d{1,2})\s+([A-Z]{3})\s+(\d{4})/;
const SHORT_DATE = /^(\d{1,2})\s+([A-Z]{3})$/;
const AMOUNT_ITEM = /^-?\s*\$\s?[\d,]+(\.\d{1,2})?$/;
/** Encabezados y pies que se repiten en cada página. */
const PAGE_NOISE = /^(TARJETA:|N[ÚU]MERO DE CUENTA|RFC:|\d+ de \d+$|MONTOS EN PESOS)/;

function dmy(text: string): string | null {
  const m = DATE_DMY.exec(text);
  if (!m) return null;
  const month = monthNumber(m[2]);
  return month ? isoDate(Number(m[3]), month, Number(m[1])) : null;
}

export function parseNuCredit(lines: PdfLine[]): ParsedStatement {
  const all = lines.map((l) => l.text);
  const find = (re: RegExp) => findFrom(lines, re) ?? all.find((t) => re.test(t)) ?? null;
  /** Importe al final del renglón que empieza con la etiqueta. */
  const value = (label: RegExp): { amount: string; negative: boolean } | null => {
    const line = lines.find((l) => l.items.some((i) => label.test(i.text)) || label.test(l.text));
    const last = line?.items.filter((i) => AMOUNT_ITEM.test(i.text)).at(-1);
    if (!last) return null;
    return { amount: parseAmount(last.text)!, negative: isNegativeAmount(last.text) };
  };
  const amountOf = (label: RegExp) => value(label)?.amount ?? "0.00";
  /** Importe que aparece en el texto justo después de la etiqueta (dentro de un renglón con varias columnas). */
  const inline = (label: RegExp) => {
    const line = find(label);
    if (!line) return null;
    const m = new RegExp(`${label.source}\\s*(-?\\s*\\$\\s?[\\d,]+(?:\\.\\d{1,2})?)`, "i").exec(line);
    return m ? parseAmount(m[1]) : null;
  };

  const PERIOD = /Periodo:\s*(\d{1,2}\s+[A-Z]{3}\s+\d{4})\s*-\s*(\d{1,2}\s+[A-Z]{3}\s+\d{4})/;
  const period = PERIOD.exec(findFrom(lines, /^Periodo:/, (t) => PERIOD.test(t)) ?? all.find((t) => PERIOD.test(t)) ?? "");
  const periodStart = period ? dmy(period[1]) : null;
  const periodEnd = dmy(find(/^Fecha de corte/i) ?? "") ?? (period ? dmy(period[2]) : null);
  if (!periodStart || !periodEnd) throw new Error("No se encontró el periodo del estado de cuenta");
  const dueDate = dmy(find(/^Fecha l[ií]mite de pago/i) ?? "");

  const holderIndex = all.findIndex((t) => /^TARJETA:/.test(t));
  const holderName = holderIndex > 0 ? all[holderIndex - 1].trim() : null;
  const lastFour = /(\d{4})\s*$/.exec(all[holderIndex] ?? "")?.[1] ?? null;

  // ── Movimientos del periodo ──
  const movements: StatementMovement[] = [];
  const start = lines.findIndex((l) => /^TRANSACCIONES\b/.test(l.text));
  for (let i = start + 1; start >= 0 && i < lines.length; i++) {
    const l = lines[i];
    if (/^Saldo final del periodo/i.test(l.text)) break;
    if (PAGE_NOISE.test(l.text) || l.text === holderName) continue;
    const dateMatch = SHORT_DATE.exec(l.items[0]?.text ?? "");
    const amountItem = l.items.at(-1);
    if (!dateMatch || !amountItem || !AMOUNT_ITEM.test(amountItem.text) || l.items.length < 3) continue;
    const month = monthNumber(dateMatch[2]);
    const date = month ? inferYear(Number(dateMatch[1]), month, periodEnd) : null;
    if (!date) continue;
    // En fotos o escaneos el icono de categoría se lee como símbolos sueltos ("€", "38"): se descartan.
    const middle = l.items.slice(1, -1).map((i) => i.text).filter((t) => /\p{L}{2,}/u.test(t));
    const credit = isNegativeAmount(amountItem.text);
    const joined = middle.join(" ");
    const isPayment = /pago a tu tarjeta/i.test(joined);
    // El primer texto es la categoría de Nu (p. ej. "Servicio"), salvo en pagos.
    const categoryHint = !isPayment && middle.length >= 2 && middle[0].length <= 24 ? middle[0] : null;
    const description = (categoryHint ? middle.slice(1) : isPayment ? middle.filter((m) => /pago/i.test(m)) : middle).join(" ").trim();
    const inst = / - (\d{1,2})\/(\d{1,2})$/.exec(description);
    let kind: MovementKind = "purchase";
    if (isPayment) kind = "card_payment";
    else if (credit) kind = "refund";
    else if (inst) kind = "installment";
    else if (/inter[eé]s|comisi[oó]n|^iva\b/i.test(description)) kind = "fee";
    else if (/retiro|disposici[oó]n/i.test(description)) kind = "cash_withdrawal";
    movements.push({
      date,
      description: isPayment ? "Pago a tarjeta de crédito Nu" : description,
      detail: null,
      amount: parseAmount(amountItem.text)!,
      direction: credit ? "credit" : "debit",
      kind,
      categoryHint,
      counterparty: null,
      counterpartyBank: null,
      installment: inst ? { number: Number(inst[1]), of: Number(inst[2]) } : null,
      extraordinary: false,
    });
  }

  // ── Compras a meses ──
  const installmentPlans: InstallmentPlanLine[] = [];
  const msiStart = lines.findIndex((l) => /^SALDO A MESES/i.test(l.text));
  for (let i = msiStart + 1; msiStart >= 0 && i < lines.length; i++) {
    const l = lines[i];
    if (/^Saldo total pendiente a meses/i.test(l.text)) break;
    const dateMatch = SHORT_DATE.exec(l.items[0]?.text ?? "");
    const progress = l.items.find((it) => /^\d{1,2}\/\d{1,2}$/.test(it.text));
    const amounts = l.items.filter((it) => AMOUNT_ITEM.test(it.text)).map((it) => parseAmount(it.text)!);
    if (!dateMatch || !progress || amounts.length < 3) continue;
    const month = monthNumber(dateMatch[2]);
    const date = month ? inferYear(Number(dateMatch[1]), month, periodEnd) : null;
    if (!date) continue;
    const [current, of] = progress.text.split("/").map(Number);
    const rate = l.items.find((it) => /%$/.test(it.text))?.text.replace("%", "") ?? "0";
    const firstAmount = l.items.findIndex((it) => AMOUNT_ITEM.test(it.text));
    installmentPlans.push({
      date,
      description: l.items.slice(1, firstAmount).map((it) => it.text).join(" ").trim(),
      originalAmount: amounts[0],
      annualRate: toDecimal(rate || "0").toFixed(2),
      current,
      of,
      monthly: amounts[amounts.length - 2],
      remaining: amounts[amounts.length - 1],
    });
  }

  const pendingInstallments = inline(/Saldo total pendiente a meses/) ?? sum(installmentPlans.map((p) => p.remaining));
  const periodBalance = amountOf(/^Saldo total del periodo/i);
  const card: CardSummary = {
    creditLimit: inline(/L[ií]mite de cr[eé]dito/),
    available: inline(/L[ií]mite disponible/),
    periodBalance,
    noInterestPayment: amountOf(/^Pago para no generar intereses/i),
    minimumPayment: value(/^Pago m[ií]nimo \+ meses/i)?.amount ?? amountOf(/^Pago m[ií]nimo requerido/i),
    pendingInstallments,
    interest: sum([amountOf(/^Intereses de saldo revolvente/i), amountOf(/^Intereses de saldo a meses/i), amountOf(/^Intereses de disposiciones/i)]),
    fees: sum([amountOf(/^Comisiones$/i), amountOf(/^IVA$/i)]),
    annualRate: /Tasa de inter[eé]s anual ordinaria\s*([\d.]+)%/i.exec(find(/Tasa de inter[eé]s anual ordinaria/i) ?? "")?.[1] ?? null,
    purchases: amountOf(/^Compras$/i),
    payments: amountOf(/^Pagos a tu tarjeta/i),
  };

  // ── Verificación contra los totales del banco ──
  const warnings: string[] = [];
  const debitsRead = sum(movements.filter((m) => m.direction === "debit").map((m) => m.amount));
  const creditsRead = sum(movements.filter((m) => m.direction === "credit").map((m) => m.amount));
  const installmentsDue = sum(movements.filter((m) => m.kind === "installment").map((m) => m.amount));
  const reportedDebits = sum([card.purchases, value(/^Saldo a meses con o sin intereses de este periodo/i)?.amount ?? installmentsDue, card.interest, card.fees, amountOf(/^Retiros de efectivo/i), amountOf(/^Disposiciones de Saldo/i)]);
  const reportedCredits = sum([card.payments, amountOf(/^Abonos y devoluciones/i)]);
  if (debitsRead !== reportedDebits) warnings.push(`Los cargos leídos (${debitsRead}) no coinciden con los del estado de cuenta (${reportedDebits}).`);
  if (creditsRead !== reportedCredits) warnings.push(`Los pagos y abonos leídos (${creditsRead}) no coinciden con los del estado de cuenta (${reportedCredits}).`);
  if (installmentPlans.length && sum(installmentPlans.map((p) => p.remaining)) !== pendingInstallments) warnings.push("El saldo pendiente a meses no coincide con la suma de los planes.");

  return {
    bank: "Nu",
    currency: "MXN",
    product: "Tarjeta de Crédito Nu",
    kind: "CREDIT_CARD",
    holderName,
    lastFour,
    periodStart,
    periodEnd,
    dueDate,
    openingBalance: amountOf(/^Saldo inicial del periodo/i),
    // Deuda total al corte: saldo del periodo + compras a meses aún no facturadas.
    closingBalance: toDecimal(periodBalance).plus(pendingInstallments).toFixed(2),
    reported: { credits: reportedCredits, debits: reportedDebits, creditCount: null, debitCount: null },
    movements,
    installmentPlans,
    card,
    warnings,
  };
}
