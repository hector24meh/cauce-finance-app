"use server";

import { redirect } from "next/navigation";
import { clientIp, createSession, destroySession, requireSession, requireUser } from "@/lib/auth/session";
import { logger } from "@/lib/logger";
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  verifyCodeSchema,
  registerSchema,
  resetPasswordSchema,
} from "@/schemas/auth";
import { authenticate, changePassword, registerUser, requestPasswordReset, resetPassword } from "@/services/auth-service";
import { sendVerificationCode, verifyEmailCode } from "@/services/verification-service";
import { type ActionResult, DomainError, fail, fromZodError, ok } from "@/types/action";

async function guard<T>(fn: () => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof DomainError) return fail(error.message);
    logger.error("auth.action_failed", { error });
    return fail("Ocurrió un error inesperado. Intenta de nuevo.");
  }
}

/** Sólo se permiten redirecciones internas (evita open redirect). */
function safeNext(next: unknown): string {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export async function loginAction(input: unknown, next?: string): Promise<ActionResult> {
  let destination = safeNext(next);
  const result = await guard(async () => {
    const parsed = loginSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    const user = await authenticate(parsed.data, await clientIp());
    await createSession(user.id);
    // Si dejó la configuración inicial a medias, se retoma donde se quedó.
    if (destination === "/" && user.emailVerifiedAt && !user.onboardingCompletedAt) destination = "/bienvenida";
    return ok(undefined);
  });
  if (result.ok) redirect(destination);
  return result;
}

export async function registerAction(input: unknown): Promise<ActionResult> {
  const result = await guard(async () => {
    const parsed = registerSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    const user = await registerUser(parsed.data, await clientIp());
    await createSession(user.id);
    return ok(undefined);
  });
  if (result.ok) redirect("/verificar");
  return result;
}

export async function verifyEmailAction(input: unknown): Promise<ActionResult> {
  // Después de activar la cuenta empieza el asistente de configuración (incluye conectar el correo).
  const destination = "/bienvenida";
  const result = await guard(async () => {
    const user = await requireSession();
    if (user.emailVerifiedAt) return ok(undefined);
    const parsed = verifyCodeSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    await verifyEmailCode(user.id, parsed.data.code);
    return ok(undefined);
  });
  if (result.ok) redirect(destination);
  return result;
}

export async function resendVerificationAction(): Promise<ActionResult<{ cooldownSeconds: number }>> {
  return guard(async () => {
    const user = await requireSession();
    const r = await sendVerificationCode(user.id);
    return ok(r, "Te enviamos un código nuevo");
  });
}

export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/login");
}

export async function forgotPasswordAction(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const parsed = forgotPasswordSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    await requestPasswordReset(parsed.data.email, await clientIp());
    return ok(undefined, "Si el correo está registrado, recibirás un enlace para restablecer tu contraseña.");
  });
}

export async function resetPasswordAction(input: unknown): Promise<ActionResult> {
  const result = await guard(async () => {
    const parsed = resetPasswordSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    await resetPassword(parsed.data);
    return ok(undefined);
  });
  if (result.ok) redirect("/login?reset=1");
  return result;
}

export async function changePasswordAction(input: unknown): Promise<ActionResult> {
  return guard(async () => {
    const user = await requireUser();
    const parsed = changePasswordSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    await changePassword(user.id, parsed.data);
    return ok(undefined, "Contraseña actualizada");
  });
}
