import "server-only";
import { getCurrentUser, type SessionUser } from "@/lib/auth/session";

/** Autenticación para Route Handlers: devuelve el usuario verificado o una respuesta 401/403. */
export async function apiUser(): Promise<SessionUser | Response> {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "No autenticado" }, { status: 401 });
  if (!user.emailVerifiedAt) return Response.json({ error: "Verifica tu correo para continuar" }, { status: 403 });
  return user;
}
