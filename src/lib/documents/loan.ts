import { fixedPayment, type Frequency, periodicRate } from "@/lib/finance/amortization";
import { type Evidence, findLabeled, fold, type Language, parseDate, parseMoney, parsePercent } from "@/lib/documents/text";

export type LoanKind = "AUTO" | "MORTGAGE" | "PERSONAL" | "BANK_LOAN" | "FINANCING";

export interface LoanFields {
  kind: LoanKind;
  lender: string | null;
  amount: string | null;
  annualRate: string | null;
  cat: string | null;
  termPeriods: number | null;
  frequency: Frequency;
  payment: string | null;
  firstPaymentDate: string | null;
  startDate: string | null;
  openingFee: string | null;
  /** Descripción del bien (vehículo, inmueble) si aparece. */
  asset: string | null;
}

export interface LoanReading {
  fields: LoanFields;
  evidence: Evidence[];
  warnings: string[];
}

/** Instituciones frecuentes en México (bancos y financieras automotrices). */
const LENDERS = [
  "BBVA", "Banorte", "Santander", "Banamex", "Citibanamex", "HSBC", "Scotiabank", "Inbursa", "Banregio", "Afirme", "BanCoppel", "Banco Azteca",
  "Banco del Bienestar", "Hey Banco", "Infonavit", "Fovissste", "Ford Credit", "GM Financial", "NR Finance", "Nissan Financial", "Toyota Financial",
  "Volkswagen Financial", "VW Leasing", "Kia Finance", "Hyundai Financial", "Mazda Financial", "Honda Financial", "BMW Financial", "Mercedes-Benz Financial",
  "Chrysler Capital", "Stellantis", "Crédito Real", "Kavak", "Nu", "Mercado Pago", "Coppel", "Elektra", "Liverpool",
];

const AMOUNT_LABELS = [
  /monto (?:total )?(?:del |de )?(?:credito|prestamo|financiamiento|financiado)/, /importe (?:del |de )?(?:credito|prestamo|financiamiento)/, /monto financiado/,
  /capital (?:prestado|inicial|financiado)/, /linea de credito/, /(?:loan|financed|principal) amount/, /amount financed/, /amount of (?:the )?loan/, /principal/,
];
const RATE_LABELS = [/tasa (?:de interes )?(?:ordinaria )?(?:anual|fija anual|nominal anual)/, /tasa de interes(?: ordinaria)?/, /annual (?:percentage|interest) rate/, /interest rate/, /\bapr\b/];
const TERM_LABELS = [/plazo(?: del credito| del prestamo)?/, /numero (?:de )?(?:pagos|mensualidades|amortizaciones)/, /\bterm\b/, /number of payments/];
const PAYMENT_LABELS = [/(?:monto (?:del |de la )?)?(?:pago|mensualidad|amortizacion) (?:mensual|quincenal|semanal|periodico|fijo)/, /importe (?:del |de la )?(?:pago|mensualidad)/, /mensualidad/, /monthly payment/, /payment amount/, /installment/];
const FIRST_PAYMENT_LABELS = [/(?:fecha (?:de|del) )?(?:primer|1er\.?) (?:pago|vencimiento|mensualidad)/, /first payment(?: due)?(?: date)?/];
const START_LABELS = [/fecha (?:de )?(?:firma|contratacion|celebracion|disposicion|otorgamiento|apertura)/, /fecha del contrato/, /(?:date of (?:agreement|contract|loan)|contract date|loan date|disbursement date)/];

function readTerm(s: string): { periods: number; frequency: Frequency | null } | null {
  const f = fold(s);
  const m = /(\d{1,3})\s*(meses|mensualidades|pagos|quincenas|semanas|anos|ano|years|year|months|payments|weeks)/.exec(f) ?? /^\s*[:\-]?\s*(\d{1,3})\b/.exec(f);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] ?? "";
  if (/anos?|years?/.test(unit)) return { periods: n * 12, frequency: "MONTHLY" };
  if (/quincena/.test(unit)) return { periods: n, frequency: "BIWEEKLY" };
  if (/semana|week/.test(unit)) return { periods: n, frequency: "WEEKLY" };
  return n > 0 && n <= 600 ? { periods: n, frequency: /mes|mensualidad|month/.test(unit) ? "MONTHLY" : null } : null;
}

const firstMoney = (s: string) => {
  const m = /(?:\$|mxn|usd)?\s*\d[\d.,oO ]*/i.exec(s);
  return m ? parseMoney(m[0]) : null;
};

/** ¿El texto parece un contrato, carátula o tabla de un crédito? (puntaje 0–1). */
export function loanScore(text: string): number {
  const f = fold(text);
  const hits = [
    /contrato|caratula|loan agreement|promissory|pagare/, /credito|prestamo|financiamiento|loan|financing/, /plazo|term/, /tasa|interest rate|\bapr\b/,
    /mensualidad|monthly payment|tabla de amortizacion|amortization/, /\bcat\b|costo anual total/,
  ].filter((r) => r.test(f)).length;
  return hits / 6;
}

/** Extrae los datos de un crédito (auto, hipoteca, personal) de su contrato o carátula. */
export function readLoan(lines: string[], lang: Language): LoanReading {
  const evidence: Evidence[] = [];
  const warnings: string[] = [];
  const text = lines.join("\n");
  const f = fold(text);
  const note = <T,>(field: string, r: { value: T; line: string } | null) => {
    if (r) evidence.push({ field, line: r.line.slice(0, 200) });
    return r?.value ?? null;
  };

  const kind: LoanKind =
    /automotriz|auto(?:movil)?\b|vehiculo|vehicle|car loan|auto loan/.test(f) ? "AUTO"
    : /hipotecari|vivienda|mortgage|inmueble|infonavit|fovissste/.test(f) ? "MORTGAGE"
    : /nomina|personal/.test(f) ? "PERSONAL"
    : /arrendamiento|financiamiento|financing|leasing/.test(f) ? "FINANCING"
    : "BANK_LOAN";

  // Palabra completa: "Nu" no debe coincidir dentro de "anual" ni "BBVA" dentro de otra sigla.
  const hasLender = (line: string, name: string) => new RegExp(`(^|[^a-z0-9])${fold(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z0-9])`).test(fold(line));
  const lenderLine = lines.find((l) => LENDERS.some((n) => hasLender(l, n)));
  const lender = lenderLine ? (LENDERS.filter((n) => hasLender(lenderLine, n)).sort((a, b) => b.length - a.length)[0] ?? null) : null;
  if (lender && lenderLine) evidence.push({ field: "lender", line: lenderLine.trim().slice(0, 200) });

  const amount = note("amount", findLabeled(lines, AMOUNT_LABELS, firstMoney, /pago|mensualidad|payment|comision|fee/));
  const annualRate = note("annualRate", findLabeled(lines, RATE_LABELS, parsePercent, /moratori|late/));
  const cat = note("cat", findLabeled(lines, [/\bcat\b/, /costo anual total/], parsePercent));
  const term = note("termPeriods", findLabeled(lines, TERM_LABELS, readTerm));
  let frequency: Frequency = term?.frequency ?? (/quincenal|biweekly|bi-weekly/.test(f) ? "BIWEEKLY" : /semanal|weekly/.test(f) ? "WEEKLY" : "MONTHLY");
  const payment = note("payment", findLabeled(lines, PAYMENT_LABELS, firstMoney, /total de pagos|total a pagar|total of payments/));
  if (/pago quincenal|biweekly payment/.test(f)) frequency = "BIWEEKLY";
  const firstPaymentDate = note("firstPaymentDate", findLabeled(lines, FIRST_PAYMENT_LABELS, (s) => parseDate(s, lang)));
  const startDate = note("startDate", findLabeled(lines, START_LABELS, (s) => parseDate(s, lang)));
  const openingFee = note("openingFee", findLabeled(lines, [/comision (?:por )?apertura/, /origination fee/, /opening fee/], firstMoney));
  const assetLine = lines.find((l) => /\b(marca|modelo|vehiculo|vehicle|make|model)\b/.test(fold(l)) && l.length < 160);
  const asset = assetLine ? assetLine.replace(/^\s*(descripcion del )?(vehiculo|vehicle)\s*[:\-]?\s*/i, "").trim() : null;

  // Coherencia: con monto, tasa y plazo, el pago calculado debe parecerse al del documento.
  if (amount && annualRate && term) {
    const computed = fixedPayment(amount, periodicRate(annualRate, frequency), term.periods);
    if (payment) {
      const diff = computed.minus(payment).abs().dividedBy(payment);
      if (diff.greaterThan(0.08)) warnings.push(`El pago del documento (${payment}) no coincide con el calculado (${computed.toFixed(2)}): revisa la tasa, el plazo o si el pago incluye seguros e IVA.`);
    }
  }
  if (!amount) warnings.push("No se encontró el monto del crédito.");
  if (!annualRate) warnings.push(cat ? "Sólo se encontró el CAT; la tasa de interés anual suele ser menor. Captúrala del contrato." : "No se encontró la tasa de interés anual.");
  if (!term) warnings.push("No se encontró el plazo.");

  return {
    fields: { kind, lender, amount, annualRate, cat, termPeriods: term?.periods ?? null, frequency, payment, firstPaymentDate, startDate, openingFee, asset: asset ? asset.slice(0, 120) : null },
    evidence,
    warnings,
  };
}
