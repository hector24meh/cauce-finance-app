import "server-only";
import { copyFile, mkdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { createWorker, type Worker } from "tesseract.js";
import { logger } from "@/lib/logger";

/**
 * OCR local con Tesseract (español e inglés). Todo ocurre en el servidor de Cauce: la imagen no se
 * envía a ningún servicio externo ni se guarda. Los modelos de idioma vienen de los paquetes
 * @tesseract.js-data/{spa,eng} (sin descargas en tiempo de ejecución).
 */
const LANGS = ["spa", "eng"] as const;
/** Lado mayor después de preparar la imagen: suficiente para texto de 8 pt sin desperdiciar memoria. */
const TARGET_LONG_SIDE = 2400;
const MIN_LONG_SIDE = 1600;

export interface OcrWord {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  confidence: number;
}

export interface OcrLine {
  text: string;
  words: OcrWord[];
}

export interface OcrPage {
  width: number;
  height: number;
  text: string;
  /** Confianza promedio de Tesseract (0–100). */
  confidence: number;
  lines: OcrLine[];
}

async function languageDir(): Promise<string> {
  const dir = path.join(os.tmpdir(), "cauce-tessdata");
  await mkdir(dir, { recursive: true });
  for (const lang of LANGS) {
    const target = path.join(dir, `${lang}.traineddata.gz`);
    const exists = await stat(target).then((s) => s.size > 0, () => false);
    if (!exists) await copyFile(path.join(process.cwd(), "node_modules", "@tesseract.js-data", lang, "4.0.0_best_int", `${lang}.traineddata.gz`), target);
  }
  return dir;
}

let workerPromise: Promise<Worker> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = languageDir()
      .then((dir) => createWorker([...LANGS], 1, { langPath: dir, cachePath: dir, gzip: true }))
      .catch((error) => {
        workerPromise = null;
        throw error;
      });
  }
  return workerPromise;
}

/** Una sola lectura a la vez: Tesseract usa un núcleo por trabajador y así se acota la memoria. */
function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

export class UnreadableImageError extends Error {
  constructor(message = "No se pudo abrir la imagen. Usa una foto JPG o PNG.") {
    super(message);
  }
}

/**
 * Prepara una foto para leerla: respeta la orientación del celular (EXIF), pasa a escala de grises,
 * estira el contraste y ajusta el tamaño (las fotos pequeñas se amplían, las enormes se reducen).
 */
export async function prepareImage(input: Buffer | Uint8Array): Promise<{ data: Buffer; width: number; height: number }> {
  try {
    const base = sharp(input, { limitInputPixels: 60_000_000 }).rotate();
    const meta = await base.metadata();
    const w = meta.autoOrient?.width ?? meta.width ?? 0;
    const h = meta.autoOrient?.height ?? meta.height ?? 0;
    if (!w || !h) throw new UnreadableImageError();
    const long = Math.max(w, h);
    const factor = long > TARGET_LONG_SIDE ? TARGET_LONG_SIDE / long : long < MIN_LONG_SIDE ? MIN_LONG_SIDE / long : 1;
    const { data, info } = await base
      .resize({ width: Math.round(w * factor), height: Math.round(h * factor), fit: "fill" })
      .grayscale()
      .normalize()
      .sharpen({ sigma: 0.8 })
      .png()
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch (error) {
    if (error instanceof UnreadableImageError) throw error;
    throw new UnreadableImageError();
  }
}

interface TesseractWord { text: string; confidence: number; bbox: { x0: number; y0: number; x1: number; y1: number } }
interface TesseractBlock { paragraphs: { lines: { text: string; words: TesseractWord[] }[] }[] }

/**
 * Inclinación de la página (radianes): mediana de la pendiente de los renglones que Tesseract
 * identificó (cada uno con 3+ palabras). Una hoja girada 1–2° basta para mezclar filas de una tabla.
 */
export function skewAngle(page: OcrPage): number {
  const angles: number[] = [];
  for (const l of page.lines) {
    if (l.words.length < 3) continue;
    const pts = l.words.map((w) => ({ x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 }));
    const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
    const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
    const den = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0);
    if (den < (page.width * 0.15) ** 2) continue; // renglón demasiado corto para medir
    const slope = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / den;
    if (Math.abs(slope) < 0.2) angles.push(Math.atan(slope));
  }
  if (angles.length < 3) return 0;
  angles.sort((a, b) => a - b);
  return angles[Math.floor(angles.length / 2)];
}

async function recognize(image: { data: Buffer; width: number; height: number }): Promise<OcrPage> {
  return serialize(async () => {
    const worker = await getWorker();
    const started = Date.now();
    const result = await worker.recognize(image.data, {}, { blocks: true, text: true });
    const blocks = (result.data.blocks ?? []) as unknown as TesseractBlock[];
    const lines: OcrLine[] = [];
    for (const b of blocks) {
      for (const p of b.paragraphs) {
        for (const l of p.lines) {
          const words = l.words
            .filter((w) => w.text.trim())
            .map((w) => ({ text: w.text.trim(), x0: w.bbox.x0, y0: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1, confidence: w.confidence }));
          if (words.length) lines.push({ text: words.map((w) => w.text).join(" "), words });
        }
      }
    }
    // Sólo métricas: nunca se registra el contenido del documento.
    logger.info("ocr.page", { ms: Date.now() - started, lines: lines.length, confidence: Math.round(result.data.confidence) });
    return { width: image.width, height: image.height, text: result.data.text ?? "", confidence: result.data.confidence ?? 0, lines };
  });
}

/**
 * Lee el texto de una imagen. Si la hoja está inclinada (foto a mano), se endereza la imagen con
 * el ángulo medido en una primera lectura y se vuelve a leer: el reconocimiento mejora mucho.
 */
export async function ocrImage(input: Buffer | Uint8Array, options: { prepared?: boolean } = {}): Promise<OcrPage> {
  const image = options.prepared ? await sharp(input).metadata().then((m) => ({ data: Buffer.from(input), width: m.width ?? 0, height: m.height ?? 0 })) : await prepareImage(input);
  const first = await recognize(image);
  const degrees = (skewAngle(first) * 180) / Math.PI;
  if (Math.abs(degrees) < 0.3 || Math.abs(degrees) > 10) return first;
  const { data, info } = await sharp(image.data).rotate(-degrees, { background: "#ffffff" }).png().toBuffer({ resolveWithObject: true });
  const second = await recognize({ data, width: info.width, height: info.height });
  return second.confidence + 2 >= first.confidence ? second : first;
}
