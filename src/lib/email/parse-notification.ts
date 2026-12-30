import { BANK_SENDERS } from "@/config/bank-emails";
import { parseDate } from "@/lib/import";
import { parseMoney } from "@/lib/money";

/**
 * Lector de notificaciones bancarias. Reglas explicables en español (montos, terminación de
 * tarjeta, verbos de compra/depósito, etiquetas "Destinatario:", "Monto:"…), afinadas con la
 * estructura de avisos reales de BBVA y Nu. El resultado SIEMPRE pasa por revisión del usuario.
 */

export interface EmailInput {
  from: string;
  subject: string;
  text: string;
  receivedAt: Date;
  /** Nombre del titular registrado en Cauce (ayuda a detectar transferencias a cuentas propias). */
  ownerName?: string | null;
}

export type NotificationKind = "transaction" | "ignore";
export type NotificationDirection = "EXPENSE" | "INCOME" | "TRANSFER" | "CARD_PAYMENT";

export interface ParsedNotification {
  kind: NotificationKind;
  /** Motivo legible cuando se ignora (código de seguridad, promoción…). */
  ignoreReason?: string;
  bank: string | null;
  /** EXPENSE/INCOME; TRANSFER si la contraparte es el propio titular; CARD_PAYMENT si es el pago de una tarjeta. */
  direction: NotificationDirection | null;
  /** Sentido respecto a la cuenta del banco que notifica. */
  flow: "in" | "out" | null;
  amount: string | null;
  /** Fecha calendario YYYY-MM-DD (del texto o, si no aparece, de la recepción). */
  date: string | null;
  /** Comercio, destinatario u ordenante. */
  merchant: string | null;
  counterpartyBank: string | null;
  lastFour: string | null;
  /** 0–100: qué tan completa es la extracción. */
  confidence: number;
  snippet: string;
}

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ", uuml: "ü", iquest: "¿", iexcl: "¡" };

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, e) => ENTITIES[e] ?? m);
}

/** Quita caracteres invisibles (relleno de vista previa), reglas CSS sueltas y entidades HTML. */
export function cleanText(s: string): string {
  return decodeEntities(s)
    .replace(/[​-‏⁠﻿͏­᠎]/g, "")
    .replace(/[#.]?[\w-]+\s*\{[^{}]*\}/g, " ")
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n+/g, "\n")
    .trim();
}

/** Convierte HTML de correo a texto plano legible (sin ejecutar nada). */
export function htmlToText(html: string): string {
  return cleanText(
    html
      .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
}

export function detectBank(from: string): string | null {
  const domain = from.toLowerCase().split("@").pop()?.replace(/[>\s]/g, "") ?? "";
  return BANK_SENDERS.find((b) => b.domains.some((d) => domain === d || domain.endsWith(`.${d}`)))?.bank ?? null;
}

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Descartes que se evalúan en el ASUNTO (los pies de correo mencionan "token" o promociones). */
const IGNORE_SUBJECT: [RegExp, string][] = [
  [/codigo|clave dinamica|token|otp|verificacion/, "Código de seguridad"],
  [/inicio de sesion|iniciaste sesion|nuevo dispositivo|acceso a tu (cuenta|app)/, "Aviso de acceso"],
  [/estado de cuenta/, "Estado de cuenta disponible"],
  [/promocion|oferta|aprovecha|beneficio|meses sin intereses|cashback|preaprobad|regalo/, "Promoción"],
  [/aviso de privacidad|terminos y condiciones/, "Aviso legal"],
  [/limite de (tu )?(tarjeta|credito)|linea de credito|aumento de linea/, "Cambio de límite de crédito"],
];
/** Descartes en el cuerpo, sólo si no hay señales de movimiento. */
const IGNORE_BODY: [RegExp, string][] = [
  [/(tu )?codigo (de (seguridad|verificacion|acceso) )?es:? ?\d{4,8}|no compartas este codigo/, "Código de seguridad"],
  [/detectamos un inicio de sesion|iniciaste sesion|nuevo dispositivo/, "Aviso de acceso"],
  [/(aumentaste|disminuiste|cambiaste) (tu |el )?(linea de credito|limite)/, "Cambio de límite de crédito"],
];

/** Marcas de boletín o publicidad: si además no hay monto, el correo no es un movimiento. */
const NEWSLETTER_RE = /no puedes ver bien este correo|ver (este correo )?en (tu )?navegador|darte de baja|dejar de recibir|cancelar (tu )?suscripcion/;

const CARD_PAYMENT_RE = /(recibimos (el|tu) pago|pago (que hiciste )?a tu tarjeta|pago (recibido|aplicado) (a|en) tu tarjeta|gracias por tu pago)/;
const INCOME_RE = /(recibiste|te (enviaron|depositaron|transfirieron)|hizo una transferencia a tu|deposito (recibido|a tu cuenta)|abono (a tu cuenta|recibido)|ingreso a tu cuenta|transferencia recibida|pago de nomina|nomina depositada|reembolso|devolucion)/;
const EXPENSE_RE = /(compra|cargo|consumo|pago (con|en|de|realizado)|pagaste|retiro|retiraste|transferencia (exitosa|enviada|realizada)|tu transferencia (fue|se)|enviaste|domiciliacion|cobro)/;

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
    if (/(saldo|disponible|limite|credito disponible|pago minimo|para no generar)\s*:?\s*$/.test(before)) score -= 3;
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

/** Palabras que inician la siguiente etiqueta en avisos tipo "Destinatario: X Monto: $…". */
const NEXT_LABEL = "(?=\\s+(?:monto|importe|cuenta|concepto|fecha|hora|folio|referencia|banco|entidad|clabe|tarjeta|estatus|detalles)\\b|[\\n,.]|$)";

function clean(value: string): string | null {
  const v = value.replace(/\s+(por|con|el|del)\s+(\$|mxn|la|tu)[\s\S]*$/i, "").replace(/\s{2,}/g, " ").trim();
  return v.length >= 2 ? v.slice(0, 80) : null;
}

function findCounterparty(text: string): string | null {
  const patterns = [
    new RegExp(`(?:nombre del destinatario|destinatario|beneficiario|nombre del ordenante|ordenante)\\s*:\\s*(.{2,80}?)${NEXT_LABEL}`, "i"),
    /tu transferencia para\s+(.{2,80}?)\s+se (?:envi|realiz)/i,
    /(?:^|[:\n]\s*)([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ ]{3,80}?)\s+(?:hizo|realiz[oó]|te envi[oó]) una transferencia a tu/,
    new RegExp(`(?:comercio|establecimiento|negocio)\\s*:\\s*(.{2,80}?)${NEXT_LABEL}`, "i"),
    /(?:compra|cargo|consumo|pago)[^\n]{0,45}?\sen\s+([A-ZÁÉÍÓÚÑ0-9][^\n,.]{1,60})/i,
    /(?:enviaste|transferiste|transferencia (?:enviada|realizada))\s+(?:a|para)\s+([^\n,.]{2,60})/i,
    /(?:te (?:envi[oó]|transfiri[oó])|recibiste\s+(?:una transferencia\s+)?de)\s+([^\n,.]{2,60})/i,
    new RegExp(`(?:^|\\s)nombre\\s*:\\s*(.{2,80}?)${NEXT_LABEL}`, "i"),
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const v = clean(m[1]);
      if (v) return v;
    }
  }
  return null;
}

function findCounterpartyBank(text: string): string | null {
  const m = new RegExp(`(?:entidad|banco destino|banco receptor|institucion)\\s*:\\s*(.{2,40}?)${NEXT_LABEL}`, "i").exec(text);
  return m ? clean(m[1]) : null;
}

/** Palabras con mayúscula que no son nombres y pueden seguir al saludo ("Hola, Ana Nos da gusto…"). */
const NOT_NAMES = new Set(["nos", "te", "tu", "que", "gracias", "por", "tu", "aqui", "este", "esta", "hoy", "hemos", "recibimos", "queremos", "le", "les", "su"]);

/** Titular según el saludo: "Hola, Ana María:" o "BBVA Pérez López Ana María, te compartimos". */
function findHolder(text: string): string | null {
  const m =
    /\b(?:BBVA|Banorte|Santander)\s+((?:[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+\s+){1,5}[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+),\s+te (?:compartimos|informamos)/.exec(text) ??
    /hola,?\s+((?:[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+\s*){1,4})/i.exec(text);
  return m?.[1]?.trim() ?? null;
}

const nameTokens = (s: string) => fold(s).split(/[^a-z]+/).filter((t) => t.length >= 3 && !NOT_NAMES.has(t));

/**
 * La contraparte es el propio titular si contiene todos los nombres del saludo (al menos dos)
 * o comparte al menos dos nombres/apellidos con el nombre registrado en Cauce.
 * Es una sugerencia: el usuario la confirma en la bandeja.
 */
export function isSamePerson(counterparty: string, holder: string | null, ownerName?: string | null): boolean {
  const cp = new Set(nameTokens(counterparty));
  const h = holder ? nameTokens(holder) : [];
  if (h.length >= 2 && h.every((t) => cp.has(t))) return true;
  const owner = ownerName ? nameTokens(ownerName) : [];
  return owner.length >= 2 && owner.filter((t) => cp.has(t)).length >= 2;
}

const MONTHS = /^(ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic)/;

function findDate(text: string, receivedAt: Date, timeZone: string): string {
  const m = /\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}[\s/-]+(?:de\s+)?[a-záéíóú]{3,10}\.?[\s/-]+(?:de\s+)?\d{4}|\d{4}-\d{2}-\d{2})\b/i.exec(text);
  if (m) {
    const normalized = m[1].replace(/\s+de\s+/gi, " ").replace(/[/-]/g, (c) => (/[a-z]/i.test(m[1]) ? " " : c)).replace(/(setiembre|septiembre)/i, "sep");
    const word = /[a-záéíóú]{3,}/i.exec(normalized)?.[0];
    const parsed = !word || MONTHS.test(fold(word)) ? parseDate(normalized) : null;
    // Sólo se acepta una fecha del texto si es cercana a la recepción (±10 días); si no, puede ser otra cosa (p. ej. fecha de corte).
    if (parsed && Math.abs(new Date(`${parsed}T00:00:00Z`).getTime() - receivedAt.getTime()) < 10 * 86_400_000) return parsed;
  }
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(receivedAt);
}

export function parseNotification(input: EmailInput, timeZone = "America/Mexico_City"): ParsedNotification {
  const text = cleanText(input.text.replace(/\r/g, ""));
  const subject = cleanText(input.subject);
  const all = `${subject}\n${text}`;
  const folded = fold(all);
  const foldedSubject = fold(subject);
  const bank = detectBank(input.from);
  const snippet = text.replace(/\s+/g, " ").slice(0, 480);
  const base = { bank, direction: null, flow: null, amount: null, date: null, merchant: null, counterpartyBank: null, lastFour: null, confidence: 0, snippet };

  for (const [re, reason] of IGNORE_SUBJECT) {
    if (re.test(foldedSubject)) return { ...base, kind: "ignore", ignoreReason: reason, snippet: "" };
  }

  const cardPayment = CARD_PAYMENT_RE.test(folded);
  const incoming = !cardPayment && INCOME_RE.test(folded) && !/(compra|cargo|retiro|enviaste|transferencia exitosa|tu transferencia)/.test(foldedSubject);
  const outgoing = !cardPayment && !incoming && EXPENSE_RE.test(folded);
  if (!cardPayment && !incoming && !outgoing) {
    for (const [re, reason] of IGNORE_BODY) {
      if (re.test(folded)) return { ...base, kind: "ignore", ignoreReason: reason, snippet: "" };
    }
  }

  const amount = findAmount(all);
  const flow = cardPayment || incoming ? "in" : outgoing ? "out" : null;
  if (!flow && !amount) return { ...base, kind: "ignore", ignoreReason: "Sin movimiento detectable" };
  if (!amount && NEWSLETTER_RE.test(folded)) return { ...base, kind: "ignore", ignoreReason: "Promoción", snippet: "" };

  // El tipo y la contraparte se determinan aunque falte el monto (el usuario lo completa en la bandeja).
  const merchant = cardPayment ? null : findCounterparty(all);
  const counterpartyBank = findCounterpartyBank(all);
  const holder = findHolder(text);
  const own = !!merchant && isSamePerson(merchant, holder, input.ownerName);
  const direction: NotificationDirection | null = !flow ? null : cardPayment ? "CARD_PAYMENT" : own ? "TRANSFER" : incoming ? "INCOME" : "EXPENSE";
  if (!flow || !amount) return { ...base, kind: "transaction", direction, flow, amount, merchant, counterpartyBank, confidence: 20 };

  const lastFour = findLastFour(all);
  const date = findDate(all, input.receivedAt, timeZone);
  const confidence = Math.min(100, 50 + (lastFour ? 20 : 0) + (merchant || cardPayment ? 15 : 0) + (bank ? 15 : 0));
  return { kind: "transaction", bank, direction, flow, amount, date, merchant, counterpartyBank, lastFour, confidence, snippet };
}
