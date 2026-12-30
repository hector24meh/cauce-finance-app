import { toDecimal } from "@/lib/money";

/**
 * Lector del CFDI de nómina (CFDI 3.3/4.0 con complemento Nómina 1.2) que los patrones envían por
 * correo. El XML está timbrado por el SAT: sus montos y fechas son exactos y no hay que interpretar
 * texto libre. Sólo se extrae lo necesario para registrar el ingreso; RFC, CURP, NSS y cuenta
 * bancaria no se conservan (de la cuenta sólo la terminación, para sugerir dónde se depositó).
 */
export interface NominaCfdi {
  /** Folio fiscal: identifica el recibo aunque llegue en varios correos. */
  uuid: string;
  /** Neto pagado (Total del comprobante). */
  net: string;
  perceptions: string;
  deductions: string;
  otherPayments: string;
  /** Deducciones relevantes (ISR, IMSS, …) con su importe. */
  deductionItems: { concept: string; amount: string }[];
  paymentDate: string;
  periodStart: string | null;
  periodEnd: string | null;
  employer: string | null;
  /** O = ordinaria, E = extraordinaria (aguinaldo, PTU, finiquito…). */
  extraordinary: boolean;
  /** Últimos 4 dígitos de la cuenta de depósito, si el recibo la trae. */
  accountLastFour: string | null;
  /** Nombre del trabajador, sólo para comprobar que el recibo es del usuario (no se guarda). */
  employeeName: string | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

/** Atributos de la primera etiqueta `prefijo:nombre` (cualquier prefijo de espacio de nombres). */
function tag(xml: string, name: string): Record<string, string> | null {
  const m = new RegExp(`<(?:[\\w-]+:)?${name}\\b([^>]*)>`, "i").exec(xml);
  return m ? attrs(m[1]) : null;
}

function tags(xml: string, name: string): Record<string, string>[] {
  return [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${name}\\b([^>]*)>`, "gi"))].map((m) => attrs(m[1]));
}

function attrs(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) out[m[1]] = decodeEntities(m[2]);
  return out;
}

function money(v: string | undefined): string | null {
  if (v === undefined || !/^-?\d+(\.\d+)?$/.test(v.trim())) return null;
  return toDecimal(v.trim()).toFixed(2);
}

const date = (v: string | undefined) => (v && ISO_DATE.test(v) ? v.slice(0, 10) : null);

/** Devuelve null si el XML no es un CFDI de nómina válido para registrar. */
export function parseNominaCfdi(xml: string): NominaCfdi | null {
  const comprobante = tag(xml, "Comprobante");
  const nomina = tag(xml, "Nomina");
  if (!comprobante || !nomina || comprobante.TipoDeComprobante !== "N") return null;
  if (comprobante.Moneda && comprobante.Moneda !== "MXN") return null;
  const uuid = tag(xml, "TimbreFiscalDigital")?.UUID?.toLowerCase();
  const net = money(comprobante.Total);
  const paymentDate = date(nomina.FechaPago);
  if (!uuid || !/^[0-9a-f-]{36}$/.test(uuid) || !net || !paymentDate) return null;

  const receptor = tags(xml, "Receptor");
  const employeeName = receptor.find((r) => r.Nombre)?.Nombre ?? null;
  const account = receptor.find((r) => r.CuentaBancaria)?.CuentaBancaria?.replace(/\D/g, "") ?? "";
  const deductionItems = tags(xml, "Deduccion")
    .map((d) => ({ concept: (d.Concepto ?? "").trim(), amount: money(d.Importe) }))
    .filter((d): d is { concept: string; amount: string } => !!d.concept && !!d.amount && d.amount !== "0.00")
    .sort((a, b) => Number(b.amount) - Number(a.amount));

  return {
    uuid,
    net,
    perceptions: money(nomina.TotalPercepciones) ?? money(comprobante.SubTotal) ?? net,
    deductions: money(nomina.TotalDeducciones) ?? money(comprobante.Descuento) ?? "0.00",
    otherPayments: money(nomina.TotalOtrosPagos) ?? "0.00",
    deductionItems,
    paymentDate,
    periodStart: date(nomina.FechaInicialPago),
    periodEnd: date(nomina.FechaFinalPago),
    employer: tag(xml, "Emisor")?.Nombre?.trim() || null,
    extraordinary: nomina.TipoNomina === "E",
    accountLastFour: account.length >= 4 ? account.slice(-4) : null,
    employeeName,
  };
}

/** Asuntos típicos de los correos que entregan recibos de nómina (para no descargar todo el buzón). */
export const PAYROLL_SUBJECT = /\bcfdi\b|n[oó]mina|recibo(s)? (de )?(pago|n[oó]mina|electr[oó]nico)|timbrado/i;

const shortDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Descripción del movimiento: "Nómina EMPRESA · 17/12–23/12" o "Nómina extraordinaria EMPRESA". */
export function nominaDescription(n: NominaCfdi): string {
  const who = n.employer ? ` ${n.employer}` : "";
  if (n.extraordinary) return `Nómina extraordinaria${who}`.slice(0, 160);
  const period = n.periodStart && n.periodEnd ? ` · ${shortDate(n.periodStart)}–${shortDate(n.periodEnd)}` : "";
  return `Nómina${who}${period}`.slice(0, 160);
}

/** Resumen legible del recibo (percepciones, deducciones y neto). */
export function nominaSummary(n: NominaCfdi, format: (v: string) => string): string {
  const parts = [`Percepciones ${format(n.perceptions)}`];
  if (n.otherPayments !== "0.00") parts.push(`Otros pagos ${format(n.otherPayments)}`);
  if (n.deductionItems.length) parts.push(...n.deductionItems.slice(0, 4).map((d) => `${d.concept} −${format(d.amount)}`));
  else if (n.deductions !== "0.00") parts.push(`Deducciones −${format(n.deductions)}`);
  parts.push(`Neto ${format(n.net)}`);
  const period = n.periodStart && n.periodEnd ? `Periodo ${n.periodStart} a ${n.periodEnd}. ` : "";
  return `Recibo de nómina (CFDI ${n.uuid}). ${period}${parts.join(" · ")}`;
}
