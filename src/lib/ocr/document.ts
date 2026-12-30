import "server-only";
import { getDocumentProxy, renderPageAsImage } from "unpdf";
import { extractPdfLines, type PdfItem, type PdfLine, PdfPasswordError } from "@/lib/statements/pdf";
import { ocrImage, type OcrPage, skewAngle } from "@/lib/ocr/engine";

/** Páginas máximas que se leen con OCR (cada una tarda 1–3 s). */
export const MAX_OCR_PAGES = 10;
/** Ancho de una hoja carta en puntos PDF: escala de referencia para fotos. */
const LETTER_WIDTH_PT = 612;
/** Resolución al convertir un PDF escaneado en imagen (72 pt × 3 ≈ 216 ppp). */
const RENDER_SCALE = 3;

export type DocumentFormat = "pdf" | "jpeg" | "png" | "webp" | "heic" | "unknown";

/** Tipo real del archivo por sus primeros bytes (no por la extensión ni el tipo que declara el navegador). */
export function sniffFormat(bytes: Uint8Array): DocumentFormat {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 5) === "%PDF-") return "pdf";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(4, 8) === "ftyp" && /hei|mif1|msf1|avif/.test(ascii(8, 12))) return "heic";
  return "unknown";
}

export class UnsupportedFileError extends Error {}

const DIGITISH: Record<string, string> = { O: "0", o: "0", D: "0", Q: "0", I: "1", l: "1", "|": "1", i: "1", S: "5", s: "5", B: "8", Z: "2", z: "2", G: "6", b: "6", T: "7", A: "4", g: "9", q: "9" };
const toDigits = (t: string) => t.replace(/[OoDQIl|iSsBZzGbTAgq]/g, (c) => DIGITISH[c] ?? c);
/** Día del mes desde caracteres dudosos: si la lectura más probable no es un día válido ("SO" → 50), prueba S→3 y B→3. */
const toDay = (t: string) => {
  const d = toDigits(t);
  return Number(d) <= 31 ? d : t.replace(/[Ss]/g, "3").replace(/B/g, "3").replace(/[OoDQ]/g, "0").replace(/[Il|i]/g, "1");
};

/**
 * Corrige confusiones típicas del OCR en fechas e importes ("O2/EÑE" → "02/ENE", "1,0O0.5O" →
 * "1,000.50"). Sólo toca palabras con forma de fecha o de importe; el texto libre queda igual.
 */
export function fixOcrToken(text: string): string {
  // Un carácter suelto pegado antes del día ("'02/ENE", "l05/ENE") se descarta.
  const date = /^[^0-9A-Za-z]?[|lIOo0]?([0-9OoDQIl|iSsBZzGbTAgq]{1,2})[/.]([A-Za-zÑñÉéÍí0-9]{3})$/.exec(text);
  if (date) {
    const month = date[2].toUpperCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/0/g, "O").replace(/1/g, "I");
    if (/^(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC|JAN|APR|AUG|DEC)$/.test(month)) return `${toDay(date[1]).padStart(2, "0")}/${month}`;
  }
  // Fecha corta pegada ("14DIC", "O7ENE") → "14 DIC".
  const short = /^[OoIl0]?([0-9OoIlSB]{1,2})\s?([A-Za-zÑñ]{3})$/.exec(text);
  if (short && /^[0-9OoIlS]/.test(short[1])) {
    const month = short[2].toUpperCase().replace("Ñ", "N");
    if (/^(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)$/.test(month) && /^\d{1,2}$/.test(toDay(short[1]))) return `${toDay(short[1])} ${month}`;
  }
  const amount = /^(-?\s?\$?)([0-9OoIl,]*[0-9][0-9OoIl,]*)[.,]([0-9Oo]{2})$/.exec(text);
  if (amount && /\d/.test(amount[2])) return `${amount[1]}${toDigits(amount[2])}.${toDigits(amount[3])}`;
  return text;
}

export interface DocumentText {
  lines: PdfLine[];
  /** "text": PDF digital; "ocr": imagen o PDF escaneado leído con OCR. */
  source: "text" | "ocr";
  /** Confianza promedio del OCR (sólo si source = "ocr"). */
  confidence: number | null;
  pages: number;
}

/**
 * Convierte el resultado del OCR en renglones con posiciones en puntos PDF (y hacia arriba, como
 * pdf.js), para reutilizar los mismos lectores de estados de cuenta. Las palabras cercanas se unen
 * en un fragmento, como hace un PDF digital ("SPEI ENVIADO SANTANDER").
 */
/** Endereza las coordenadas de las palabras (no la imagen): gira cada caja alrededor del centro. */
function deskew(page: OcrPage): OcrPage {
  const angle = skewAngle(page);
  if (Math.abs(angle) < 0.002) return page;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const cx = page.width / 2;
  const cy = page.height / 2;
  return {
    ...page,
    lines: page.lines.map((l) => ({
      ...l,
      words: l.words.map((w) => {
        const x = (w.x0 + w.x1) / 2 - cx;
        const y = (w.y0 + w.y1) / 2 - cy;
        const nx = x * cos - y * sin + cx;
        const ny = x * sin + y * cos + cy;
        const hw = (w.x1 - w.x0) / 2;
        const hh = (w.y1 - w.y0) / 2;
        return { ...w, x0: nx - hw, x1: nx + hw, y0: ny - hh, y1: ny + hh };
      }),
    })),
  };
}

export function ocrPageToLines(raw: OcrPage, pageNumber: number, pageWidthPt = LETTER_WIDTH_PT): PdfLine[] {
  const page = deskew(raw);
  const scale = pageWidthPt / page.width;
  // Ruido típico del escaneo: bordes de tabla ("|"), subrayados y marcas sueltas.
  const words = page.lines
    .flatMap((l) => l.words)
    .map((w) => ({ ...w, text: fixOcrToken(w.text.replace(/^[|¦]+|[|¦]+$/g, "")) }))
    .filter((w) => w.text && !/^[|=_~•·]+$/.test(w.text)); // "-" se conserva: marca importes negativos y rangos
  if (!words.length) return [];
  // Renglones por altura, sin importar los bloques de Tesseract: en una tabla cada columna puede
  // quedar en un bloque distinto y así la fila completa (fecha, concepto, importes) vuelve a unirse.
  const heights = words.map((w) => w.y1 - w.y0).sort((x, y) => x - y);
  const typical = heights[Math.floor(heights.length / 2)] || 10;
  const rows: { center: number; words: typeof words }[] = [];
  for (const w of [...words].sort((x, y) => (x.y0 + x.y1) / 2 - (y.y0 + y.y1) / 2)) {
    const center = (w.y0 + w.y1) / 2;
    const row = rows.find((r) => Math.abs(r.center - center) <= typical * 0.5);
    if (row) {
      row.words.push(w);
      row.center = (row.center * (row.words.length - 1) + center) / row.words.length;
    } else rows.push({ center, words: [w] });
  }
  const out: PdfLine[] = [];
  for (const row of rows) {
    const sorted = row.words.sort((x, y) => x.x0 - y.x0);
    const items: PdfItem[] = [];
    let current: { text: string; x0: number; x1: number } | null = null;
    for (const w of sorted) {
      // Un espacio normal mide ~0.3–0.5 veces la altura de la letra; más que eso es otra columna.
      if (current && w.x0 - current.x1 <= typical * 0.9) {
        current.text += ` ${w.text}`;
        current.x1 = w.x1;
      } else {
        if (current) items.push({ text: current.text, x: current.x0 * scale, right: current.x1 * scale });
        current = { text: w.text, x0: w.x0, x1: w.x1 };
      }
    }
    if (current) items.push({ text: current.text, x: current.x0 * scale, right: current.x1 * scale });
    for (const it of items) it.text = fixOcrToken(it.text);
    // Signo o símbolo separado del importe ("-" "$1,000.00") → un solo fragmento, como en el PDF digital.
    for (let k = items.length - 2; k >= 0; k--) {
      if (/^(-|\$|-\s?\$)$/.test(items[k].text) && /^\$?\s?\d[\d,]*\.\d{2}$/.test(items[k + 1].text)) {
        items.splice(k, 2, { text: `${items[k].text} ${items[k + 1].text}`.replace(/^-\s?\$?\s?/, "- $").replace(/^\$\s/, "$"), x: items[k].x, right: items[k + 1].right });
      }
    }
    out.push({ page: pageNumber, y: (page.height - row.center) * scale, items, text: items.map((i) => i.text).join(" ") });
  }
  return out.sort((x, y) => y.y - x.y);
}

async function ocrPdf(bytes: Uint8Array, password?: string): Promise<DocumentText> {
  let pdf;
  try {
    pdf = await getDocumentProxy(bytes.slice(), password ? { password } : {});
  } catch (error) {
    if ((error as { name?: string }).name === "PasswordException") throw new PdfPasswordError(!!password);
    throw error;
  }
  if (pdf.numPages > MAX_OCR_PAGES) throw new UnsupportedFileError(`El PDF escaneado tiene ${pdf.numPages} páginas; se pueden leer hasta ${MAX_OCR_PAGES}. Sube sólo las páginas necesarias.`);
  const lines: PdfLine[] = [];
  let confidence = 0;
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const widthPt = page.getViewport({ scale: 1 }).width;
    const png = await renderPageAsImage(pdf, p, { canvasImport: () => import("@napi-rs/canvas"), scale: RENDER_SCALE });
    const ocr = await ocrImage(Buffer.from(png));
    confidence += ocr.confidence;
    lines.push(...ocrPageToLines(ocr, p, widthPt));
  }
  await pdf.cleanup?.();
  return { lines, source: "ocr", confidence: confidence / pdf.numPages, pages: pdf.numPages };
}

/**
 * Lee cualquier documento: PDF digital (texto con posiciones), PDF escaneado o foto (OCR local).
 * Lanza PdfPasswordError si el PDF tiene contraseña y UnsupportedFileError si el formato no se puede leer.
 */
export async function readDocument(bytes: Uint8Array, options: { password?: string } = {}): Promise<DocumentText> {
  const format = sniffFormat(bytes);
  if (format === "heic") throw new UnsupportedFileError("Las fotos HEIC del iPhone no se pueden leer todavía. En Ajustes › Cámara › Formatos elige «Más compatible», o comparte la foto como JPG.");
  if (format === "unknown") throw new UnsupportedFileError("Formato no compatible. Sube un PDF o una foto JPG, PNG o WEBP.");
  if (format === "pdf") {
    const lines = await extractPdfLines(bytes.slice(), options.password);
    const chars = lines.map((l) => l.text).join("").replace(/\s+/g, "").length;
    if (chars >= 80) return { lines, source: "text", confidence: null, pages: Math.max(...lines.map((l) => l.page), 1) };
    return ocrPdf(bytes, options.password);
  }
  const ocr = await ocrImage(bytes);
  return { lines: ocrPageToLines(ocr, 1), source: "ocr", confidence: ocr.confidence, pages: 1 };
}
