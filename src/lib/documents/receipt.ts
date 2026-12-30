import { type Evidence, fold, type Language, moneyIn, parseDate } from "@/lib/documents/text";

export interface ReceiptFields {
  merchant: string | null;
  date: string | null;
  total: string | null;
  paymentMethod: "CASH" | "DEBIT_CARD" | "CREDIT_CARD" | "TRANSFER" | null;
  /** Terminación de la tarjeta impresa en el ticket (****1234). */
  cardLastFour: string | null;
}

export interface ReceiptReading {
  fields: ReceiptFields;
  evidence: Evidence[];
  warnings: string[];
}

/** ¿El texto parece un ticket, factura o recibo de compra? (puntaje 0–1). */
export function receiptScore(text: string): number {
  const f = fold(text);
  const hits = [/\btotal\b/, /subtotal|sub total/, /\biva\b|\btax\b|impuesto/, /ticket|recibo|receipt|factura|invoice|nota de venta/, /cambio|efectivo|tarjeta|cash|card|visa|mastercard/, /gracias|thank you/].filter((r) => r.test(f)).length;
  return hits / 6;
}

const TOTAL_LINE = /\b(total a pagar|importe total|total mxn|gran total|total|amount due|grand total|balance due|total due)\b/;
const NOT_TOTAL = /sub ?total|total de articulos|total items|total de piezas|ahorro|descuento|savings|discount|iva|tax|propina sugerida/;
const NOISE = /^(ticket|recibo|receipt|factura|invoice|rfc|r\.f\.c|tel|telefono|phone|www\.|http|fecha|date|caja|cajero|folio|sucursal|#)/;

/** Extrae comercio, fecha, total y forma de pago de un ticket o recibo. */
export function readReceipt(lines: string[], lang: Language): ReceiptReading {
  const evidence: Evidence[] = [];
  const warnings: string[] = [];
  const folded = lines.map(fold);

  // Total: el renglón "TOTAL" más abajo (los tickets repiten totales parciales arriba).
  let total: string | null = null;
  for (let i = lines.length - 1; i >= 0 && !total; i--) {
    if (!TOTAL_LINE.test(folded[i]) || NOT_TOTAL.test(folded[i])) continue;
    const amounts = moneyIn(lines[i]).length ? moneyIn(lines[i]) : i + 1 < lines.length ? moneyIn(lines[i + 1]) : [];
    if (amounts.length) {
      total = amounts[amounts.length - 1];
      evidence.push({ field: "total", line: lines[i].trim().slice(0, 200) });
    }
  }
  if (!total) {
    // Sin etiqueta legible: el importe mayor del ticket.
    const all = lines.flatMap(moneyIn).map(Number);
    if (all.length) {
      total = Math.max(...all).toFixed(2);
      warnings.push("No se leyó la palabra «Total»: se tomó el importe más alto del ticket. Verifícalo.");
    }
  }

  let date: string | null = null;
  for (const l of lines) {
    date = parseDate(l, lang);
    if (date) {
      evidence.push({ field: "date", line: l.trim().slice(0, 200) });
      break;
    }
  }

  // Comercio: el primer renglón con letras que no sea un encabezado genérico, RFC o dirección.
  const merchantLine = lines.slice(0, 8).find((l, i) => {
    const f = folded[i];
    return /[a-z]{3,}/.test(f) && !NOISE.test(f) && !/\d{5}/.test(f) && !/\b(av|calle|col|c\.p|cp|blvd|street|st\.)\b/.test(f) && l.trim().length <= 60;
  });
  const merchant = merchantLine ? merchantLine.replace(/[^\p{L}\p{N}&.'\- ]/gu, " ").replace(/\s+/g, " ").trim() : null;
  if (merchantLine) evidence.push({ field: "merchant", line: merchantLine.trim() });

  const all = folded.join(" ");
  const paymentMethod =
    /credito|credit/.test(all) && /tarjeta|card|visa|master|amex/.test(all) ? "CREDIT_CARD"
    : /debito|debit/.test(all) ? "DEBIT_CARD"
    : /efectivo|cash|cambio\b|change due/.test(all) ? "CASH"
    : /transferencia|spei|transfer/.test(all) ? "TRANSFER"
    : /tarjeta|card|visa|mastercard|amex/.test(all) ? "DEBIT_CARD"
    : null;
  const four = /(?:\*{2,}|x{2,}|terminacion|ending in|ending)\s*(\d{4})\b/i.exec(lines.join(" "));

  if (!total) warnings.push("No se encontró el total del ticket.");
  if (!date) warnings.push("No se encontró la fecha; se usará la de hoy.");
  return { fields: { merchant, date, total, paymentMethod, cardLastFour: four?.[1] ?? null }, evidence, warnings };
}
