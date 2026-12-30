import { findFrom } from "./pdf";
import { toDecimal } from "@/lib/money";
import type { PdfLine } from "./pdf";
import {
  inferYear,
  isoDate,
  monthNumber,
  type MovementKind,
  type ParsedStatement,
  parseAmount,
  type StatementMovement,
  stripNumbers,
  sum,
  titleCase,
} from "./types";

/** Estado de cuenta de débito de BBVA México (Libretón, cuenta de nómina y similares). */
export function isBbvaDebit(text: string): boolean {
  return /BBVA MEXICO/i.test(text) && /Detalle de Movimientos Realizados/i.test(text) && /Saldo Anterior/i.test(text);
}

const DAY_MONTH = /^(\d{2})\/([A-Z]{3})$/;
const PLAIN_AMOUNT = /^[\d,]+\.\d{2}$/;
/** Encabezados y pies de página que interrumpen la tabla de movimientos. */
const PAGE_NOISE = /^(Estado de Cuenta|Libret[oó]n|PAGINA \d|No\. de Cuenta|No\. de Cliente|BBVA MEXICO, S\.A\.|Av\. Paseo de la Reforma|La GAT Real)/i;
/** Renglón con nombre de persona o empresa (sin dígitos ni etiquetas). */
const NAME_LINE = /^[\p{L}\d][\p{L}\d .&,]{3,}$/u;
const isName = (t: string) => NAME_LINE.test(t) && (t.match(/\p{L}/gu)?.length ?? 0) >= 4 && !/\d{4,}/.test(t) && !/^(Referencia|RFC|REF)/i.test(t);

const DEFAULT_CARGO_RIGHT = 417;

function dmyNumeric(text: string): string | null {
  const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(text);
  return m ? isoDate(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

interface RawMovement {
  dates: string[];
  description: string;
  amount: string;
  direction: "debit" | "credit";
  extra: string[];
}

export function parseBbvaDebit(lines: PdfLine[]): ParsedStatement {
  const texts = lines.map((l) => l.text);
  const find = (re: RegExp) => findFrom(lines, re) ?? texts.find((t) => re.test(t)) ?? "";
  const PERIOD = /DEL (\d{2}\/\d{2}\/\d{4}) AL (\d{2}\/\d{2}\/\d{4})/;
  const period = PERIOD.exec(findFrom(lines, /^Periodo/i, (t) => PERIOD.test(t)) ?? texts.find((t) => PERIOD.test(t)) ?? "");
  const periodStart = period ? dmyNumeric(period[1]) : null;
  const periodEnd = dmyNumeric(find(/^Fecha de Corte/i)) ?? (period ? dmyNumeric(period[2]) : null);
  if (!periodStart || !periodEnd) throw new Error("No se encontró el periodo del estado de cuenta");

  const account = /No\. de Cuenta\s+(\d+)/.exec(find(/^No\. de Cuenta/))?.[1] ?? "";
  const firstPage = lines.filter((l) => l.page === 1);
  const infoIndex = firstPage.findIndex((l) => /Informaci[oó]n Financiera/i.test(l.text));
  const holderName = firstPage
    .slice(0, infoIndex > 0 ? infoIndex : undefined)
    .map((l) => l.text)
    .find((t) => /^[A-ZÁÉÍÓÚÑÜ]+( [A-ZÁÉÍÓÚÑÜ]+){2,}$/.test(t) && !/BBVA|ESTADO|CUENTA|LIBRET/.test(t)) ?? null;

  /** Último importe del renglón de "Comportamiento" (y su número de movimientos). */
  const behavior = (label: RegExp) => {
    const line = lines.find((l) => l.items.some((i) => label.test(i.text)));
    if (!line) return { amount: "0.00", count: null as number | null };
    const at = line.items.findIndex((i) => label.test(i.text));
    const after = line.items.slice(at + 1);
    const amount = after.map((i) => i.text).find((t) => PLAIN_AMOUNT.test(t));
    const count = after.map((i) => i.text).find((t) => /^\d+$/.test(t));
    return { amount: amount ? parseAmount(amount)! : "0.00", count: count ? Number(count) : null };
  };
  const opening = behavior(/^Saldo Anterior$/i).amount;
  const credits = behavior(/^Dep[oó]sitos \/ Abonos/i);
  const debits = behavior(/^Retiros \/ Cargos/i);
  const closing = behavior(/^Saldo Final$/i).amount;

  // Columnas alineadas a la derecha: CARGOS | ABONOS | SALDO OPERACIÓN | SALDO LIQUIDACIÓN.
  const header = lines.find((l) => l.items.some((i) => i.text === "CARGOS"));
  const cargoRight = header?.items.find((i) => i.text === "CARGOS")?.right ?? DEFAULT_CARGO_RIGHT;
  // Distancias relativas al ancho entre «CARGOS» y «LIQUIDACION» (177 pt en el PDF original): así la
  // clasificación funciona igual en fotos y escaneos con otra escala o márgenes.
  const liqRight = header?.items.find((i) => /LIQUIDACI[OÓ]N$/.test(i.text))?.right;
  const span = liqRight && liqRight > cargoRight ? liqRight - cargoRight : 177;
  const columnOf = (right: number): "debit" | "credit" | "balance" => (right <= cargoRight + span * 0.085 ? "debit" : right <= cargoRight + span * 0.34 ? "credit" : "balance");

  const raw: RawMovement[] = [];
  const start = lines.findIndex((l) => /Detalle de Movimientos Realizados/i.test(l.text));
  for (let i = start + 1; start >= 0 && i < lines.length; i++) {
    const l = lines[i];
    if (/^Total de Movimientos/i.test(l.text)) break;
    if (PAGE_NOISE.test(l.text) || l === header || /^FECHA\b/.test(l.text)) continue;
    const isMovement = DAY_MONTH.test(l.items[0]?.text ?? "") && DAY_MONTH.test(l.items[1]?.text ?? "");
    if (!isMovement) {
      raw.at(-1)?.extra.push(l.text);
      continue;
    }
    const amounts = l.items.slice(2).filter((it) => PLAIN_AMOUNT.test(it.text) && columnOf(it.right) !== "balance");
    const amount = amounts[0];
    if (!amount) continue;
    const dates = l.items.slice(0, 2).map((it) => {
      const m = DAY_MONTH.exec(it.text)!;
      const month = monthNumber(m[2]);
      return month ? inferYear(Number(m[1]), month, periodEnd) : null;
    });
    if (dates.some((d) => !d)) continue;
    raw.push({
      dates: dates as string[],
      description: l.items.slice(2).filter((it) => !PLAIN_AMOUNT.test(it.text)).map((it) => it.text).join(" ").trim(),
      amount: parseAmount(amount.text)!,
      direction: columnOf(amount.right) === "debit" ? "debit" : "credit",
      extra: [],
    });
  }

  const movements = raw.map(classify);
  const reportedTotals = {
    debits: parseAmount(/TOTAL IMPORTE CARGOS\s+([\d,]+\.\d{2})/.exec(find(/TOTAL IMPORTE CARGOS/))?.[1] ?? "") ?? debits.amount,
    credits: parseAmount(/TOTAL IMPORTE ABONOS\s+([\d,]+\.\d{2})/.exec(find(/TOTAL IMPORTE ABONOS/))?.[1] ?? "") ?? credits.amount,
  };
  const warnings: string[] = [];
  const readDebits = movements.filter((m) => m.direction === "debit");
  const readCredits = movements.filter((m) => m.direction === "credit");
  if (sum(readDebits.map((m) => m.amount)) !== reportedTotals.debits || (debits.count !== null && readDebits.length !== debits.count)) {
    warnings.push(`Se leyeron ${readDebits.length} cargos por ${sum(readDebits.map((m) => m.amount))}; el banco reporta ${debits.count ?? "?"} por ${reportedTotals.debits}.`);
  }
  if (sum(readCredits.map((m) => m.amount)) !== reportedTotals.credits || (credits.count !== null && readCredits.length !== credits.count)) {
    warnings.push(`Se leyeron ${readCredits.length} abonos por ${sum(readCredits.map((m) => m.amount))}; el banco reporta ${credits.count ?? "?"} por ${reportedTotals.credits}.`);
  }
  if (toDecimal(opening).plus(reportedTotals.credits).minus(reportedTotals.debits).toFixed(2) !== closing) warnings.push("El saldo final no cuadra con el saldo anterior más abonos menos cargos.");

  return {
    bank: "BBVA",
    currency: "MXN",
    product: /Libret[oó]n[^\n]*/i.exec(find(/Libret[oó]n/i))?.[0].replace(/BBVA MEXICO.*/i, "").trim() || "Cuenta BBVA",
    kind: "DEPOSIT",
    holderName,
    lastFour: account.length >= 4 ? account.slice(-4) : null,
    periodStart,
    periodEnd,
    dueDate: null,
    openingBalance: opening,
    closingBalance: closing,
    reported: { credits: reportedTotals.credits, debits: reportedTotals.debits, creditCount: credits.count, debitCount: debits.count },
    movements,
    installmentPlans: [],
    card: null,
    warnings,
  };
}

/** Texto útil de un renglón de detalle: sin números de referencia ni la palabra "Referencia". */
function cleanDetail(line: string): string {
  return stripNumbers(line.replace(/Referencia.*$/i, "").replace(/^(RFC|REF|BNET|AUT)[:\s].*$/i, "")).replace(/^[\s\-/.]+|[\s\-/.]+$/g, "");
}

function classify(r: RawMovement): StatementMovement {
  const date = r.dates.reduce((a, b) => (a < b ? a : b));
  const desc = r.description.replace(/\s+/g, " ").trim();
  // El último renglón con forma de nombre es la contraparte (beneficiario u ordenante).
  const counterpartyRaw = [...r.extra].reverse().find(isName) ?? null;
  const counterparty = counterpartyRaw ? titleCase(counterpartyRaw.replace(/\s+/g, " ").trim()) : null;
  const concept = r.extra.length ? cleanDetail(r.extra[0].replace(/^BNET\s+\d+\s*/i, "")) : "";
  const bnetConcept = /^BNET\s+\d+\s+(.+?)(\s+Referencia.*)?$/i.exec(r.extra[0] ?? "")?.[1]?.trim() ?? null;
  const all = `${desc} ${r.extra.join(" ")}`.toUpperCase();
  let kind: MovementKind = r.direction === "debit" ? "purchase" : "other";
  let description = stripNumbers(desc);
  let counterpartyBank: string | null = null;
  let extraordinary = false;

  const sent = /^SPEI ENVIADO\s*(.*)$/i.exec(desc);
  const received = /^SPEI RECIBIDO\s*(.*)$/i.exec(desc);
  if (/NOMINA|AGUINALDO|\bPTU\b/.test(all) && r.direction === "credit") {
    kind = "payroll";
    extraordinary = /AGUINALDO|\bPTU\b/.test(all);
    const employer = counterparty && !/^Pago De Nomina/i.test(counterparty) ? counterparty : null;
    description = `${extraordinary ? "Aguinaldo" : "Nómina"}${employer ? ` ${employer}` : ""}`;
    counterpartyBank = received?.[1]?.trim() || null;
  } else if (sent || (r.direction === "debit" && /^SPEI\b/i.test(desc))) {
    kind = "transfer_out";
    counterpartyBank = sent?.[1]?.trim() || null;
    description = counterparty ? `Transferencia a ${counterparty}` : `Transferencia SPEI${counterpartyBank ? ` a ${counterpartyBank}` : ""}`;
  } else if (received || (r.direction === "credit" && /^SPEI\b/i.test(desc))) {
    kind = "transfer_in";
    counterpartyBank = received?.[1]?.trim() || null;
    description = counterparty ? `Transferencia de ${counterparty}` : `Transferencia SPEI recibida${counterpartyBank ? ` de ${counterpartyBank}` : ""}`;
  } else if (/PAGO CUENTA DE TERCERO|TRASPASO A TERCERO/i.test(desc)) {
    kind = "transfer_out";
    description = `Pago a cuenta de tercero${bnetConcept ? `: ${bnetConcept}` : ""}`;
  } else if (/RETIRO CAJERO|RETIRO EN CAJERO|DISPOSICION EFECTIVO/i.test(desc)) {
    kind = "cash_withdrawal";
    description = "Retiro de efectivo en cajero";
    return { date, description, detail: null, amount: r.amount, direction: r.direction, kind: "cash_withdrawal", categoryHint: null, counterparty: null, counterpartyBank: null, installment: null, extraordinary: false };
  } else if (/^COMISION|^IVA COMISION|^INTERESES? (COBRADOS|MORATORIOS)/i.test(desc)) {
    kind = "fee";
  } else if (r.direction === "credit") {
    kind = /DEVOLUCION|REEMBOLSO|BONIFICACION/i.test(desc) ? "refund" : "other";
  }

  const detail = [concept && !description.toLowerCase().includes(concept.toLowerCase()) ? concept : null, counterparty && !description.includes(counterparty) ? counterparty : null].filter(Boolean).join(" · ") || null;
  return {
    date,
    description: description.slice(0, 160),
    detail,
    amount: r.amount,
    direction: r.direction,
    kind,
    categoryHint: null,
    counterparty,
    counterpartyBank,
    installment: null,
    extraordinary,
  };
}
