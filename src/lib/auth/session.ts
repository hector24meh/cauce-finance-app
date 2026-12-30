import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, SESSION_TTL_DAYS } from "@/config/app";
import { isProduction } from "@/config/env";
import { db } from "@/lib/db";
import { generateToken, sha256 } from "@/lib/auth/crypto";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  timezone: string;
  currency: string;
  emailVerifiedAt: Date | null;
  wantsEmailSync: boolean;
  onboardingCompletedAt: Date | null;
  onboardingStep: string | null;
  tourCompletedAt: Date | null;
  tourDismissedAt: Date | null;
}

/** Crea la sesión en BD y fija la cookie. Sólo puede llamarse desde Server Actions o Route Handlers. */
export async function createSession(userId: string): Promise<void> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86_400_000);
  const userAgent = (await headers()).get("user-agent")?.slice(0, 255) ?? null;
  await db.session.create({ data: { userId, tokenHash: sha256(token), expiresAt, userAgent } });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: sha256(token) } });
  store.delete(SESSION_COOKIE);
}

/** Usuario de la sesión actual (memoizado por petición). */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    select: {
      id: true,
      expiresAt: true,
      lastUsedAt: true,
      user: { select: { id: true, email: true, name: true, timezone: true, currency: true, emailVerifiedAt: true, wantsEmailSync: true, onboardingCompletedAt: true, onboardingStep: true, tourCompletedAt: true, tourDismissedAt: true } },
    },
  });
  if (!session) return null;
  if (session.expiresAt.getTime() <= Date.now()) {
    await db.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  // Actualiza "último uso" como máximo una vez por hora para no escribir en cada petición.
  if (Date.now() - session.lastUsedAt.getTime() > 3_600_000) {
    await db.session.update({ where: { id: session.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
  }
  return session.user;
});

/** Exige sesión aunque el correo no esté verificado (sólo para el flujo de verificación). */
export async function requireSession(): Promise<SessionUser> {
  const user = await getCurrentUser();
  // La ruta limpia una cookie inválida antes de mandar al login (evita bucles con el middleware).
  if (!user) redirect("/api/auth/clear-session");
  return user;
}

/**
 * Exige sesión con correo verificado; si falta la verificación, manda a /verificar.
 * Úsese en layouts, páginas, acciones y rutas del área privada.
 */
export async function requireUser(): Promise<SessionUser> {
  const user = await requireSession();
  if (!user.emailVerifiedAt) redirect("/verificar");
  return user;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}
