import { getDocumentProxy } from "unpdf";

/**
 * Texto de un PDF con posiciones. Los estados de cuenta son tablas: además del texto, las
 * coordenadas permiten saber en qué columna (cargo, abono, saldo) está cada importe.
 */
export interface PdfItem {
  text: string;
  /** Borde izquierdo y derecho en puntos PDF (los importes van alineados a la derecha). */
  x: number;
  right: number;
}

export interface PdfLine {
  page: number;
  y: number;
  items: PdfItem[];
  /** Texto de la línea, con los fragmentos separados por un espacio. */
  text: string;
}

export class PdfPasswordError extends Error {
  constructor(readonly incorrect: boolean) {
    super(incorrect ? "La contraseña del PDF es incorrecta" : "El PDF está protegido con contraseña");
  }
}

export const MAX_STATEMENT_PAGES = 40;

/**
 * Texto del renglón a partir del primer fragmento que cumple `re` (anclada con ^). En fotos y
 * escaneos puede haber ruido antes de la etiqueta (logotipos, bordes de tabla).
 */
export function findFrom(lines: PdfLine[], re: RegExp, accept: (text: string) => boolean = () => true): string | null {
  for (const l of lines) {
    for (let k = 0; k < l.items.length; k++) {
      const t = l.items.slice(k).map((i) => i.text).join(" ");
      if (re.test(t) && accept(t)) return t;
    }
  }
  return null;
}

/** Agrupa los fragmentos por renglón (misma altura, con tolerancia) y los ordena de izquierda a derecha. */
export async function extractPdfLines(bytes: ArrayBuffer | Uint8Array, password?: string): Promise<PdfLine[]> {
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)), password ? { password } : {});
  } catch (error) {
    const name = (error as { name?: string }).name;
    if (name === "PasswordException") throw new PdfPasswordError(!!password);
    throw error;
  }
  if (pdf.numPages > MAX_STATEMENT_PAGES) throw new Error(`El PDF tiene más de ${MAX_STATEMENT_PAGES} páginas`);
  const lines: PdfLine[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const rows: { y: number; items: PdfItem[] }[] = [];
    for (const raw of content.items) {
      if (!("str" in raw)) continue;
      const text = raw.str.replace(/\s+/g, " ").trim();
      if (!text) continue;
      const x = raw.transform[4];
      const y = raw.transform[5];
      const row = rows.find((r) => Math.abs(r.y - y) <= 2.5);
      const item = { text, x, right: x + raw.width };
      if (row) row.items.push(item);
      else rows.push({ y, items: [item] });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      lines.push({ page: p, y: r.y, items: r.items, text: r.items.map((i) => i.text).join(" ") });
    }
  }
  await pdf.cleanup?.();
  return lines;
}
