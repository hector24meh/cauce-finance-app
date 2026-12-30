/**
 * Utilidades para interpretar texto de documentos financieros en español o inglés, tolerantes a
 * errores típicos de OCR (O por 0, espacios dentro de cifras, acentos perdidos).
 */
export type Language = "es" | "en";

/** Minúsculas, sin acentos y con espacios normalizados: para buscar etiquetas. */
export function fold(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/\s+/g, " ").trim();
}

const ES_WORDS = /\b(de|del|la|el|los|las|pago|fecha|credito|plazo|tasa|monto|importe|mensual|cliente|total|cuenta|interes)\b/g;
const EN_WORDS = /\b(the|of|and|payment|date|loan|term|rate|amount|monthly|customer|total|account|interest|due)\b/g;

export function detectLanguage(text: string): Language {
  const f = fold(text);
  return (f.match(EN_WORDS)?.length ?? 0) > (f.match(ES_WORDS)?.length ?? 0) * 1.2 ? "en" : "es";
}

/**
 * Importe a texto con dos decimales. Acepta "$250,000.00", "250 000.00", "250.000,00" (formato
 * europeo), "MXN 1,234" y corrige O→0 dentro de cifras. Devuelve null si no hay un número claro.
 */
export function parseMoney(raw: string): string | null {
  const s = raw.replace(/(?<=\d)[oO](?=[\d.,])|(?<=[\d.,])[oO](?=\d)/g, "0").replace(/(?<=\d) (?=\d{3}\b)/g, "");
  const m = /(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/.exec(s);
  if (!m) return null;
  let n = m[1];
  const euro = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(n) || /^\d+,\d{1,2}$/.test(n);
  n = euro ? n.replace(/\./g, "").replace(",", ".") : n.replace(/,/g, "");
  const value = Number(n);
  return Number.isFinite(value) && value > 0 ? value.toFixed(2) : null;
}

/** Todos los importes con formato de dinero de un renglón (con $ o con dos decimales). */
export function moneyIn(line: string): string[] {
  const out: string[] = [];
  const re = /(?:\$|mxn|usd|us\$)\s*[\d.,oO ]*\d|\b\d{1,3}(?:,\d{3})+(?:\.\d{2})?\b|\b\d+\.\d{2}\b/gi;
  for (const m of line.matchAll(re)) {
    const v = parseMoney(m[0]);
    if (v) out.push(v);
  }
  return out;
}

const MONTHS: Record<string, number> = {
  ene: 1, enero: 1, jan: 1, january: 1, feb: 2, febrero: 2, february: 2, mar: 3, marzo: 3, march: 3, abr: 4, abril: 4, apr: 4, april: 4,
  may: 5, mayo: 5, jun: 6, junio: 6, june: 6, jul: 7, julio: 7, july: 7, ago: 8, agosto: 8, aug: 8, august: 8, sep: 9, sept: 9, septiembre: 9,
  setiembre: 9, september: 9, oct: 10, octubre: 10, october: 10, nov: 11, noviembre: 11, november: 11, dic: 12, diciembre: 12, dec: 12, december: 12,
};

const iso = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCMonth() === m - 1 && date.getUTCDate() === d && y >= 1990 && y <= 2100 ? date.toISOString().slice(0, 10) : null;
};
const fullYear = (y: number) => (y < 100 ? 2000 + y : y);

/**
 * Primera fecha de un texto: "15/02/2027", "15-02-27", "2027-02-15", "15 de febrero de 2027",
 * "15 FEB 2027", "February 15, 2027". En inglés, "02/15/2027" se lee mes/día.
 */
export function parseDate(text: string, lang: Language): string | null {
  const f = fold(text);
  let m = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(f);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(f);
  if (m) {
    const a = +m[1], b = +m[2], y = fullYear(+m[3]);
    const [d, mo] = lang === "en" && a <= 12 && b > 12 ? [b, a] : lang === "en" && a <= 12 && b <= 12 ? [b, a] : [a, b];
    return iso(y, mo, d) ?? iso(y, d, mo);
  }
  m = /\b(\d{1,2})(?:\s+de)?\s+([a-z]{3,10})\.?(?:\s+de|\s+del|,)?\s+(\d{4})\b/.exec(f);
  if (m && MONTHS[m[2]]) return iso(+m[3], MONTHS[m[2]], +m[1]);
  m = /\b([a-z]{3,10})\.?\s+(\d{1,2}),?\s+(\d{4})\b/.exec(f);
  if (m && MONTHS[m[1]]) return iso(+m[3], MONTHS[m[1]], +m[2]);
  return null;
}

/** Porcentaje ("13.50 %", "13,5%", "13.50 por ciento"). */
export function parsePercent(text: string): string | null {
  const m = /(\d{1,3}(?:[.,]\d{1,4})?)\s*(?:%|por ciento|percent)/i.exec(text.replace(/(?<=\d)[oO]/g, "0"));
  if (!m) return null;
  const v = Number(m[1].replace(",", "."));
  return v > 0 && v < 200 ? v.toFixed(2) : null;
}

export interface Evidence {
  field: string;
  /** Renglón del documento de donde salió el dato (para que el usuario lo verifique). */
  line: string;
}

/**
 * Busca el primer renglón que contiene alguna de las etiquetas y devuelve el valor que hay después
 * de la etiqueta en ese renglón o, si está vacío, en el siguiente (formularios en dos renglones).
 */
export function findLabeled<T>(lines: string[], labels: RegExp[], read: (s: string) => T | null, exclude?: RegExp): { value: T; line: string } | null {
  for (const label of labels) {
    for (let i = 0; i < lines.length; i++) {
      const f = fold(lines[i]);
      const m = label.exec(f);
      if (!m || (exclude && exclude.test(f))) continue;
      const after = lines[i].slice(Math.min(m.index + m[0].length, lines[i].length));
      const own = read(after);
      if (own !== null) return { value: own, line: lines[i].trim() };
      const next = i + 1 < lines.length ? read(lines[i + 1]) : null;
      if (next !== null) return { value: next, line: `${lines[i].trim()} ${lines[i + 1].trim()}` };
    }
  }
  return null;
}
