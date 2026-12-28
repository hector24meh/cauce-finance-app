import { apiUser } from "@/lib/auth/api";
import { isSameOrigin } from "@/lib/auth/origin";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { logger } from "@/lib/logger";
import { ingestRawEmail } from "@/services/email-service";

const MAX_FILES = 50;
const MAX_BYTES = 2 * 1024 * 1024;

/** Recibe correos exportados (.eml) y los procesa con el mismo lector que Gmail. */
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "Origen no permitido" }, { status: 403 });
  const user = await apiUser();
  if (user instanceof Response) return user;
  const rl = await consumeRateLimit(`email-upload:${user.id}`, 30, 3600);
  if (!rl.allowed) return Response.json({ error: "Demasiadas cargas. Intenta más tarde." }, { status: 429 });
  const form = await request.formData().catch(() => null);
  const files = (form?.getAll("files") ?? []).filter((f): f is File => f instanceof File);
  if (!files.length) return Response.json({ error: "Adjunta al menos un correo (.eml)" }, { status: 400 });
  if (files.length > MAX_FILES) return Response.json({ error: `Máximo ${MAX_FILES} correos por carga` }, { status: 400 });
  const results = [];
  for (const file of files) {
    if (file.size > MAX_BYTES) { results.push({ name: file.name, status: "rejected", reason: "Supera 2 MB" }); continue; }
    try {
      const r = await ingestRawEmail(user.id, await file.arrayBuffer(), "UPLOAD", { timeZone: user.timezone });
      results.push({ name: file.name.slice(0, 120), ...r });
    } catch (error) {
      logger.warn("email.upload_failed", { error });
      results.push({ name: file.name.slice(0, 120), status: "rejected", reason: "No es un correo válido" });
    }
  }
  return Response.json({ results });
}
