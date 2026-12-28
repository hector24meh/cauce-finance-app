import "server-only";
import { env } from "@/config/env";

/**
 * Protección CSRF para Route Handlers que modifican o procesan datos: exige que la petición
 * provenga del mismo origen (las Server Actions de Next ya lo verifican por su cuenta).
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    const o = new URL(origin);
    return o.host === host || o.origin === new URL(env.APP_URL).origin;
  } catch {
    return false;
  }
}
