import { isValidISODate } from "@/lib/dates";
import { merchantKey } from "@/lib/finance/analytics";
import { normalizeDescription } from "@/lib/text";
import { Decimal, parseMoney } from "@/lib/money";

/**
 * Normalización de estados de cuenta importados (CSV/Excel). Lógica pura y probada:
 * el servidor la usa para validar; el cliente sólo muestra el resultado.
 */

export type DateFormat = "auto" | "DMY" | "MDY" | "YMD";
export type AmountMode = "signed" | "split";
/** En "signed": qué signo representa un cargo. Los bancos suelen usar negativo; las tarjetas, positivo. */
export type SignConvention = "negative_is_expense" | "positive_is_expense";

export interface ColumnMapping {
  date: number;
  description: number;
  amountMode: AmountMode;
  amount?: number;
  debit?: number;
  credit?: number;
  category?: number | null;
  notes?: number | null;
  dateFormat: DateFormat;
  sign: SignConvention;
}

const MONTHS_ES: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12 };
const MONTHS_EN: Record<string, number> = { jan: 1, apr: 4, aug: 8, dec: 12 };

const pad = (n: number) => String(n).padStart(2, "0");
function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const s = `${y}-${pad(m)}-${pad(d)}`;
  return isValidISODate(s) ? s : null;
}

/** Interpreta fechas comunes: 2026-03-05, 05/03/2026, 5-mar-2026, 05 MAR 26, serial de Excel. */
export function parseDate(raw: string, format: DateFormat = "auto"): string | null {
  const s = raw.trim().toLowerCase().replace(/\./g, "");
  if (!s) return null;
  // Serial de Excel (días desde 1899-12-30).
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86_400_000);
    return d.toISOString().slice(0, 10);
  }
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
  if (isoMatch && (format === "auto" || format === "YMD")) return iso(+isoMatch[1], +isoMatch[2], +isoMatch[3]);
  const named = /^(\d{1,2})[\s/-]*([a-z]{3})[a-z]*[\s/-]*(\d{2,4})$/.exec(s);
  if (named) {
    const m = MONTHS_ES[named[2]] ?? MONTHS_EN[named[2]];
    return m ? iso(+named[3], m, +named[1]) : null;
  }
  const num = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(s);
  if (num) {
    const [a, b, y] = [+num[1], +num[2], +num[3]];
    if (format === "MDY") return iso(y, a, b);
    if (format === "DMY") return iso(y, b, a);
    // Automático: en México el estándar es día/mes; si el primero > 12 no hay ambigüedad.
    return a > 12 || b <= 12 ? iso(y, b, a) : iso(y, a, b);
  }
  return null;
}

export interface NormalizedRow {
  index: number;
  date: string | null;
  description: string;
  /** Monto positivo. */
  amount: string | null;
  type: "INCOME" | "EXPENSE" | null;
  categoryHint: string | null;
  notes: string | null;
  errors: string[];
}

export function normalizeRow(cells: string[], index: number, map: ColumnMapping): NormalizedRow {
  const errors: string[] = [];
  const cell = (i?: number | null) => (i === undefined || i === null || i < 0 ? "" : String(cells[i] ?? "").trim());
  const date = parseDate(cell(map.date), map.dateFormat);
  if (!date) errors.push("Fecha no reconocida");
  const description = cell(map.description).replace(/\s+/g, " ").slice(0, 200);
  if (description.length < 2) errors.push("Descripción vacía");

  let signed: Decimal | null = null;
  if (map.amountMode === "signed") {
    const v = parseMoney(cell(map.amount));
    if (v) signed = map.sign === "negative_is_expense" ? v : v.negated();
  } else {
    const debit = parseMoney(cell(map.debit));
    const credit = parseMoney(cell(map.credit));
    if (debit && !debit.isZero()) signed = debit.abs().negated();
    else if (credit && !credit.isZero()) signed = credit.abs();
  }
  if (!signed || signed.isZero()) errors.push("Monto no válido");
  return {
    index,
    date,
    description,
    amount: signed && !signed.isZero() ? signed.abs().toFixed(2) : null,
    type: signed ? (signed.isNegative() ? "EXPENSE" : "INCOME") : null,
    categoryHint: cell(map.category) || null,
    notes: cell(map.notes) || null,
    errors,
  };
}

/** Heurística para preseleccionar el mapeo a partir de los encabezados. */
export function guessMapping(headers: string[]): Partial<ColumnMapping> {
  const h = headers.map((x) => normalizeDescription(x));
  const find = (...keys: string[]) => h.findIndex((x) => keys.some((k) => x.includes(k)));
  const debit = find("cargo", "retiro", "debito", "debit", "egreso");
  const credit = find("abono", "deposito", "credito", "credit", "ingreso");
  const amount = find("monto", "importe", "amount", "cantidad");
  return {
    date: find("fecha", "date", "dia"),
    description: find("descripcion", "concepto", "description", "detalle", "movimiento", "referencia"),
    amountMode: debit >= 0 && credit >= 0 ? "split" : "signed",
    amount: amount >= 0 ? amount : undefined,
    debit: debit >= 0 ? debit : undefined,
    credit: credit >= 0 ? credit : undefined,
    category: find("categoria", "category") >= 0 ? find("categoria", "category") : null,
  };
}

/** Palabras clave → nombre de categoría por defecto (respaldo cuando no hay historial). */
const KEYWORDS: [RegExp, string][] = [
  [/walmart|soriana|chedraui|la comer|costco|sams|superama|oxxo|7 ?eleven|bodega aurrera|heb|tianguis|mercado(?! pago)/, "Alimentación"],
  [/rappi|uber eats|didi food|restaurante|taqueria|starbucks|cafe|sushi|pizza|vips|sanborns|carls jr|burger|mcdonald|kfc|italianni|creperi|rest /, "Alimentación"],
  [/pemex|gasolin|shell|bp |mobil|uber|didi|cabify|estacionamiento|caseta|metro|tag |trans urban|metrorrey|ecovia/, "Transporte"],
  [/cfe|telmex|totalplay|izzi|megacable|telcel|at&t|movistar|naturgy|gas natural|agua|sacmex/, "Servicios"],
  [/netflix|spotify|disney|hbo|max |prime video|amazon prime|apple|icloud|google one|youtube|chatgpt|adobe/, "Suscripciones"],
  [/farmacia|similares|doctor|hospital|laboratorio|smart fit|sports world|gimnasio|dentista/, "Salud"],
  [/cinepolis|cinemex|ticketmaster|steam|playstation|xbox|boliche|museo/, "Entretenimiento"],
  [/liverpool|palacio de hierro|amazon|mercado libre|zara|h&m|coppel|home depot|ikea|suburbia/, "Compras"],
  [/renta|arrendamiento|predial|mantenimiento/, "Vivienda"],
  [/qualitas|gnp|axa|mapfre|seguro/, "Seguros"],
  [/petco|veterinari|croquetas|\+kota/, "Mascotas"],
  [/colegiatura|udemy|coursera|platzi|libreria|gandhi|curso/, "Educación"],
  [/nomina|nómina|salario|sueldo/, "Salario"],
  [/comision|interes|iva comision/, "Intereses y comisiones"],
];

export interface CategoryRef {
  id: string;
  name: string;
  kind: "INCOME" | "EXPENSE";
}

/**
 * Sugiere categoría en orden de confianza explicable:
 *  1. categoría indicada en el archivo (si coincide con una existente),
 *  2. la que el usuario usó antes para el mismo comercio,
 *  3. palabras clave.
 */
export function suggestCategory(
  row: Pick<NormalizedRow, "description" | "type" | "categoryHint">,
  categories: CategoryRef[],
  history: Map<string, string>,
): { categoryId: string | null; source: "file" | "history" | "keyword" | null } {
  const kind = row.type === "INCOME" ? "INCOME" : "EXPENSE";
  const pool = categories.filter((c) => c.kind === kind);
  if (row.categoryHint) {
    // Singular o plural indistinto ("Restaurante" ↔ "Restaurantes", "Servicio" ↔ "Servicios").
    const stem = (v: string) => normalizeDescription(v).replace(/(es|s)$/, "");
    const hint = stem(row.categoryHint);
    const match = pool.find((c) => stem(c.name) === hint);
    if (match) return { categoryId: match.id, source: "file" };
  }
  const fromHistory = history.get(`${kind}:${merchantKey(row.description)}`);
  if (fromHistory && pool.some((c) => c.id === fromHistory)) return { categoryId: fromHistory, source: "history" };
  const text = normalizeDescription(row.description);
  for (const [re, name] of KEYWORDS) {
    if (re.test(text)) {
      const match = pool.find((c) => c.name === name);
      if (match) return { categoryId: match.id, source: "keyword" };
    }
  }
  return { categoryId: null, source: null };
}
