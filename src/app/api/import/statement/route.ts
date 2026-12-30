import { RATE_LIMITS } from "@/config/app";
import { apiUser } from "@/lib/auth/api";
import { isSameOrigin } from "@/lib/auth/origin";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { logger } from "@/lib/logger";
import { parseStatementLines, PdfPasswordError, ScannedStatementError, UnsupportedStatementError } from "@/lib/statements";
import { readDocument, sniffFormat, UnsupportedFileError } from "@/lib/ocr/document";
import { UnreadableImageError } from "@/lib/ocr/engine";
import { analyzeStatement, fileHash, MAX_STATEMENT_BYTES } from "@/services/statement-service";

/**
 * Recibe el estado de cuenta (multipart: file, password opcional, accountId opcional), lo lee y
 * devuelve la propuesta de importación. Acepta el PDF original y también PDF escaneados o fotos, que
 * se leen con OCR local; en ese caso los totales del banco verifican que la lectura sea correcta.
 * No guarda el archivo ni escribe movimientos.
 */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Origen no permitido" }, { status: 403 });
  const user = await apiUser();
  if (user instanceof Response) return user;
  const rl = await consumeRateLimit(`import:${user.id}`, RATE_LIMITS.import.limit, RATE_LIMITS.import.windowSeconds);
  if (!rl.allowed) return Response.json({ error: "Demasiadas importaciones. Intenta más tarde." }, { status: 429 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const password = form?.get("password");
  const accountId = form?.get("accountId");
  if (!(file instanceof File)) return Response.json({ error: "Adjunta el PDF del estado de cuenta" }, { status: 400 });
  if (file.size > MAX_STATEMENT_BYTES) return Response.json({ error: "El PDF supera 10 MB" }, { status: 413 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (sniffFormat(bytes) === "unknown") return Response.json({ error: "Sube el PDF del estado de cuenta o una foto JPG o PNG" }, { status: 422 });
  try {
    const doc = await readDocument(bytes.slice(), { password: typeof password === "string" && password ? password.slice(0, 100) : undefined });
    const parsed = parseStatementLines(doc.lines);
    if (doc.source === "ocr") {
      parsed.warnings.unshift(`Se leyó con OCR (foto o escaneo, ${Math.round(doc.confidence ?? 0)} % de legibilidad). Revisa los movimientos antes de importar.`);
    }
    const preview = await analyzeStatement(user.id, parsed, { fileHash: fileHash(bytes), fileName: file.name.slice(0, 255), accountId: typeof accountId === "string" ? accountId : null });
    return Response.json(preview);
  } catch (error) {
    if (error instanceof PdfPasswordError) return Response.json({ error: error.message, needsPassword: true }, { status: 422 });
    if (error instanceof UnsupportedStatementError || error instanceof ScannedStatementError || error instanceof UnsupportedFileError || error instanceof UnreadableImageError) {
      return Response.json({ error: error.message }, { status: 422 });
    }
    logger.error("statement.parse_failed", { error });
    return Response.json({ error: "No se pudo leer el estado de cuenta. Verifica que sea el PDF original descargado del banco." }, { status: 422 });
  }
}
