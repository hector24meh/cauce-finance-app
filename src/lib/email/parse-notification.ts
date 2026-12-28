import { BANK_SENDERS } from "@/config/bank-emails";
import { parseDate } from "@/lib/import";
import { parseMoney } from "@/lib/money";

/**
 * Lector de notificaciones bancarias. Reglas explicables y genéricas (montos, terminación de
 * tarjeta, verbos de compra/depósito) que funcionan con la mayoría de los formatos en español.
 * No depende de la plantilla exacta de cada banco; el resultado SIEMPRE pasa por revisión del
 * usuario antes de registrarse.
 */

export interface EmailInput {
  from: string;
  subject: string;
  text: string;
  receivedAt: Date;
}

export type NotificationKind = "transaction" | "ignore";

export interface ParsedNotification {
  kind: NotificationKind;
  /** Motivo legible cuando se ignora (código de seguridad, promoción…). */
  ignoreReason?: string;
  bank: string | null;
  direction: "EXPENSE" | "INCOME" | null;
  amount: string | null;
  /** Fecha calendario YYYY-MM-DD (del texto o, si no aparece, de la recepción). */
  date: string | null;
  merchant: string | null;
  lastFour: string | null;
  /** 0–100: qué tan completa es la extracción. */
  confidence: number;
  snippet: string;
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", uuml: "ü" };

/** Convierte HTML de correo a texto plano legible (sin ejecutar nada). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, e) => ENTITIES[e] ?? m)
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n+/g, "\n")
    .trim();
}

export function detectBank(from: string): string | null {
  const domain = from.toLowerCase().split("@").pop()?.replace(/[>\s]/g, "") ?? "";
  return BANK_SENDERS.find((b) => b.domains.some((d) => domain === d || domain.endsWith(`.${d}`)))?.bank ?? null;
}

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Correos que nunca representan un movimiento: se descartan sin guardarse.
const IGNORE_RULES: [RegExp, string][] = [
  [/codigo (de )?(seguridad|verificacion|acceso)|clave dinamica|token|otp|no compartas este codigo/, "Código de seguridad"],
  [/inicio de sesion|iniciaste sesion|nuevo dispositivo|acceso a tu cuenta/, "Aviso de acceso"],
  [/estado de cuenta (ya esta )?disponible|tu estado de cuenta/, "Estado de cuenta disponible"],
  [/promocion|oferta|aprovecha|beneficio exclusivo|meses sin intereses en|cashback de regalo|preaprobad/, "Promoción"],
  [/actualizamos (nuestro|el) aviso de privacidad|terminos y condiciones/, "Aviso legal"],
];

const INCOME_RE = /(recibiste|te (enviaron|depositaron|transfirieron)|deposito (recibido|a tu cuenta)|abono (a tu cuenta|recibido)|ingreso a tu cuenta|transferencia recibida|pago de nomina|nomina depositada|reembolso|devolucion)/;
const EXPENSE_RE = /(compra|cargo|consumo|pago (con|en|de|realizado)|pagaste|retiro|retiraste|transferencia (enviada|realizada)|enviaste|domiciliacion|cobro)/;

const AMOUNT_RE = /(?:mxn|\$)\s?-?\s?\d{1,3}(?:[,\s]\d{3})*(?:\.\d{2})?|\d{1,3}(?:,\d{3})*\.\d{2}\s?(?:mxn|pesos)/gi;

function findAmount(text: string): string | null {
  const folded = fold(text);
  const matches = [...text.matchAll(AMOUNT_RE)].map((m) => ({ raw: m[0], index: m.index ?? 0 }));
  if (!matches.length) return null;
  // Se prefiere el monto más cercano a una palabra clave de movimiento; se evitan saldos y límites.
  const scored = matches.map((m) => {
    // Contexto de la misma línea: evita que la etiqueta de una línea vecina (p. ej. "saldo") contamine.
    const lineStart = folded.lastIndexOf("\n", m.index - 1) + 1;
    const before = folded.slice(Math.max(lineStart, m.index - 60), m.index);
    let score = 0;
    if (/(compra|cargo|monto|importe|por|retiro|transferencia|deposito|abono|pago|recibiste|enviaste|cantidad)/.test(before)) score += 2;
    if (/(saldo|disponible|limite|credito disponible|pago minimo|para no generar)/.test(before)) score -= 3;
    return { ...m, score };
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  const value = parseMoney(scored[0].raw.replace(/mxn|pesos/gi, ""));
  return value && !value.isZero() ? value.abs().toFixed(2) : null;
}

function findLastFour(text: string): string | null {
  const m =
    /terminaci[oó]n\s*(?:en\s*)?:?\s*\*?\s*(\d{4})/i.exec(text) ??
    /(?:\*{2,}|•{2,}|x{2,})\s?(\d{4})\b/i.exec(text) ??
    /tarjeta\s+(?:de\s+(?:cr[eé]dito|d[eé]bito)\s+)?(?:n[uú]m(?:ero)?\.?\s*)?(?:\*+\s*)?(\d{4})\b/i.exec(text) ??
    /cuenta\s+(?:con\s+terminaci[oó]n\s+)?\*+\s?(\d{4})\b/i.exec(text);
  return m?.[1] ?? null;
}

function findMerchant(text: string): string | null {
  const patterns = [
    /(?:comercio|establecimiento|negocio)\s*:\s*([^\n]{2,80})/i,
    /(?:compra|cargo|consumo|pago)[^\n]{0,45}?\sen\s+([A-ZÁÉÍÓÚÑ0-9][^\n,.]{1,60})/i,
    /(?:enviaste|transferiste|transferencia (?:enviada|realizada))\s+(?:a|para)\s+([^\n,.]{2,60})/i,
    /(?:te (?:envi[oó]|transfiri[oó])|recibiste\s+(?:una transferencia\s+)?de)\s+([^\n,.]{2,60})/i,
    /concepto\s*:\s*([^\n]{2,80})/i,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const value = m[1].replace(/\s+(por|con|el|del)\s+(\$|mxn|la|tu)[\s\S]*$/i, "").replace(/\s{2,}/g, " ").trim();
      if (value.length >= 2) return value.slice(0, 80);
    }
  }
  return null;
}

function findDate(text: string, receivedAt: Date, timeZone: string): string {
  const m = /\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+(?:de\s+)?[a-záéíóú]{3,10}\.?\s+(?:de\s+)?\d{4}|\d{4}-\d{2}-\d{2})\b/i.exec(text);
  if (m) {
    const normalized = m[1].replace(/\s+de\s+/gi, " ").replace(/(setiembre|septiembre)/i, "sep");
    const parsed = parseDate(normalized);
    // Sólo se acepta una fecha del texto si es cercana a la recepción (±10 días); si no, puede ser otra cosa (p. ej. fecha de corte).
    if (parsed && Math.abs(new Date(`${parsed}T00:00:00Z`).getTime() - receivedAt.getTime()) < 10 * 86_400_000) return parsed;
  }
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(receivedAt);
}

export function parseNotification(input: EmailInput, timeZone = "America/Mexico_City"): ParsedNotification {
  const text = input.text.replace(/\r/g, "").trim();
  const subject = input.subject.trim();
  const all = `${subject}\n${text}`;
  const folded = fold(all);
  const bank = detectBank(input.from);
  const snippet = text.replace(/\s+/g, " ").slice(0, 480);
  const base = { bank, direction: null, amount: null, date: null, merchant: null, lastFour: null, confidence: 0, snippet };

  for (const [re, reason] of IGNORE_RULES) {
    if (re.test(folded)) return { ...base, kind: "ignore", ignoreReason: reason, snippet: "" };
  }
  const isIncome = INCOME_RE.test(folded);
  const isExpense = EXPENSE_RE.test(folded);
  const direction = isIncome && !/(compra|cargo|retiro|enviaste)/.test(fold(subject)) ? "INCOME" : isExpense ? "EXPENSE" : null;
  const amount = findAmount(all);
  if (!direction || !amount) {
    return { ...base, kind: direction || amount ? "transaction" : "ignore", ignoreReason: direction || amount ? undefined : "Sin movimiento detectable", direction, amount, confidence: direction || amount ? 20 : 0 };
  }
  const lastFour = findLastFour(all);
  const merchant = findMerchant(all);
  const date = findDate(all, input.receivedAt, timeZone);
  const confidence = Math.min(100, 50 + (lastFour ? 20 : 0) + (merchant ? 15 : 0) + (bank ? 15 : 0));
  return { kind: "transaction", bank, direction, amount, date, merchant, lastFour, confidence, snippet };
}
