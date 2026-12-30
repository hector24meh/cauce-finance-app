import { RATE_LIMITS } from "@/config/app";
import { apiUser } from "@/lib/auth/api";
import { isSameOrigin } from "@/lib/auth/origin";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { analyzeDocument } from "@/lib/documents";
import { logger } from "@/lib/logger";
import { readDocument, sniffFormat, UnsupportedFileError } from "@/lib/ocr/document";
import { UnreadableImageError } from "@/lib/ocr/engine";
import { PdfPasswordError } from "@/lib/statements";
import { MAX_STATEMENT_BYTES } from "@/services/statement-service";

export const maxDuration = 120;

/**
 * Lee una foto o un PDF (digital o escaneado) y dice qué es: estado de cuenta, contrato de crédito,
 * ticket o recibo, con los datos encontrados y el renglón de donde salió cada uno. Todo se procesa
 * en este servidor (OCR local); no se guarda el archivo ni el texto: el usuario confirma qué registrar.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Origen no permitido" }, { status: 403 });
  const user = await apiUser();
  if (user instanceof Response) return user;
  const rl = await consumeRateLimit(`import:${user.id}`, RATE_LIMITS.import.limit, RATE_LIMITS.import.windowSeconds);
  if (!rl.allowed) return Response.json({ error: "Demasiados documentos seguidos. Intenta en unos minutos." }, { status: 429 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const password = form?.get("password");
  if (!(file instanceof File)) return Response.json({ error: "Adjunta una foto o un PDF" }, { status: 400 });
  if (file.size > MAX_STATEMENT_BYTES) return Response.json({ error: "El archivo supera 10 MB" }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (sniffFormat(bytes) === "unknown") return Response.json({ error: "Formato no compatible. Sube un PDF o una foto JPG, PNG o WEBP." }, { status: 422 });

  try {
    const doc = await readDocument(bytes, { password: typeof password === "string" && password ? password.slice(0, 100) : undefined });
    const analysis = analyzeDocument(doc.lines);
    return Response.json({ ...analysis, source: doc.source, confidence: doc.confidence === null ? null : Math.round(doc.confidence), pages: doc.pages });
  } catch (error) {
    if (error instanceof PdfPasswordError) return Response.json({ error: error.message, needsPassword: true }, { status: 422 });
    if (error instanceof UnsupportedFileError || error instanceof UnreadableImageError) return Response.json({ error: error.message }, { status: 422 });
    logger.error("document.scan_failed", { error });
    return Response.json({ error: "No se pudo leer el documento. Intenta con una foto más nítida o con el PDF original." }, { status: 422 });
  }
}
