import { RATE_LIMITS } from "@/config/app";
import { apiUser } from "@/lib/auth/api";
import { isSameOrigin } from "@/lib/auth/origin";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { logger } from "@/lib/logger";
import { MAX_IMPORT_BYTES, parseSpreadsheet } from "@/services/import-service";
import { DomainError } from "@/types/action";

/** Recibe el archivo (multipart) y devuelve encabezados y filas como texto para el asistente. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Origen no permitido" }, { status: 403 });
  const user = await apiUser();
  if (user instanceof Response) return user;
  const rl = await consumeRateLimit(`import:${user.id}`, RATE_LIMITS.import.limit, RATE_LIMITS.import.windowSeconds);
  if (!rl.allowed) return Response.json({ error: "Demasiadas importaciones. Intenta más tarde." }, { status: 429 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Adjunta un archivo" }, { status: 400 });
  if (file.size > MAX_IMPORT_BYTES) return Response.json({ error: "El archivo supera 5 MB" }, { status: 413 });
  try {
    const parsed = await parseSpreadsheet(file.name, await file.arrayBuffer());
    return Response.json({ fileName: file.name.slice(0, 255), ...parsed });
  } catch (error) {
    if (error instanceof DomainError) return Response.json({ error: error.message }, { status: 422 });
    logger.error("import.parse_failed", { error });
    return Response.json({ error: "No se pudo leer el archivo. Verifica que sea CSV o Excel válido." }, { status: 422 });
  }
}
