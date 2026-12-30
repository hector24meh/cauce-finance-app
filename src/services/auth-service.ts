import "server-only";
import { Prisma } from "@prisma/client";
import { PASSWORD_RESET_TTL_MINUTES, RATE_LIMITS } from "@/config/app";
import { env } from "@/config/env";
import { db } from "@/lib/db";
import { burnPasswordCheck, generateToken, hashPassword, sha256, verifyPassword } from "@/lib/auth/crypto";
import { consumeRateLimit, resetRateLimit } from "@/lib/auth/rate-limit";
import { sendMail } from "@/lib/mailer";
import { audit } from "@/services/audit-service";
import { seedDefaultCategories } from "@/services/category-service";
import { seedNotificationPreferences } from "@/services/notification-service";
import { sendVerificationCode } from "@/services/verification-service";
import { logger } from "@/lib/logger";
import { DomainError } from "@/types/action";
import type { ChangePasswordInput, LoginInput, RegisterInput, ResetPasswordInput } from "@/schemas/auth";

const GENERIC_LOGIN_ERROR = "Correo o contraseña incorrectos";

export async function registerUser(input: RegisterInput, ip: string): Promise<{ id: string }> {
  const rl = await consumeRateLimit(`register:${ip}`, RATE_LIMITS.register.limit, RATE_LIMITS.register.windowSeconds);
  if (!rl.allowed) throw new DomainError("Demasiados intentos. Intenta más tarde.");

  const passwordHash = await hashPassword(input.password);
  try {
    const user = await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { name: input.name, email: input.email, passwordHash, wantsEmailSync: input.wantsEmailSync },
        select: { id: true },
      });
      await seedDefaultCategories(created.id, tx);
      await seedNotificationPreferences(created.id, tx);
      return created;
    });
    await audit({ userId: user.id, action: "auth.register", entity: "User", entityId: user.id, metadata: { wantsEmailSync: input.wantsEmailSync } });
    // La cuenta queda sin activar hasta capturar el código enviado al correo.
    try {
      await sendVerificationCode(user.id, { skipCooldown: true });
    } catch (error) {
      // Si el envío falla, el usuario puede reenviarlo desde la pantalla de verificación.
      logger.error("auth.verification_send_failed", { error });
    }
    return user;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new DomainError("Ya existe una cuenta con ese correo");
    }
    throw error;
  }
}

export async function authenticate(input: LoginInput, ip: string): Promise<{ id: string; emailVerifiedAt: Date | null; onboardingCompletedAt: Date | null }> {
  const ipLimit = await consumeRateLimit(`login:ip:${ip}`, RATE_LIMITS.login.limit * 3, RATE_LIMITS.login.windowSeconds);
  const emailKey = `login:email:${sha256(input.email)}`;
  const emailLimit = await consumeRateLimit(emailKey, RATE_LIMITS.login.limit, RATE_LIMITS.login.windowSeconds);
  if (!ipLimit.allowed || !emailLimit.allowed) {
    const minutes = Math.ceil(Math.max(ipLimit.retryAfterSeconds, emailLimit.retryAfterSeconds) / 60);
    throw new DomainError(`Demasiados intentos. Intenta de nuevo en ${minutes} min.`);
  }

  const user = await db.user.findUnique({ where: { email: input.email }, select: { id: true, passwordHash: true, emailVerifiedAt: true, onboardingCompletedAt: true } });
  if (!user) {
    await burnPasswordCheck(input.password);
    throw new DomainError(GENERIC_LOGIN_ERROR);
  }
  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    await audit({ userId: user.id, action: "auth.login_failed", entity: "User", entityId: user.id });
    throw new DomainError(GENERIC_LOGIN_ERROR);
  }
  await resetRateLimit(emailKey);
  await audit({ userId: user.id, action: "auth.login", entity: "User", entityId: user.id });
  return { id: user.id, emailVerifiedAt: user.emailVerifiedAt, onboardingCompletedAt: user.onboardingCompletedAt };
}

/**
 * Solicitud de recuperación. Responde igual exista o no el correo (anti-enumeración).
 * El token sólo se guarda hasheado y expira en 30 minutos; solicitarlo invalida los anteriores.
 */
export async function requestPasswordReset(email: string, ip: string): Promise<void> {
  const rl = await consumeRateLimit(`reset:${ip}`, RATE_LIMITS.passwordReset.limit, RATE_LIMITS.passwordReset.windowSeconds);
  if (!rl.allowed) throw new DomainError("Demasiadas solicitudes. Intenta más tarde.");

  const user = await db.user.findUnique({ where: { email }, select: { id: true, name: true, email: true } });
  if (!user) return;

  const token = generateToken();
  await db.$transaction([
    db.passwordResetToken.deleteMany({ where: { userId: user.id, usedAt: null } }),
    db.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MINUTES * 60_000),
      },
    }),
  ]);
  const link = `${env.APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
  await sendMail({
    to: user.email,
    subject: "Restablece tu contraseña de Cauce",
    text: `Hola ${user.name},\n\nPara restablecer tu contraseña abre este enlace (válido ${PASSWORD_RESET_TTL_MINUTES} minutos):\n${link}\n\nSi no lo solicitaste, ignora este mensaje.`,
    html: `<p>Hola ${escapeHtml(user.name)},</p><p>Para restablecer tu contraseña abre este enlace (válido ${PASSWORD_RESET_TTL_MINUTES} minutos):</p><p><a href="${link}">Restablecer contraseña</a></p><p>Si no lo solicitaste, ignora este mensaje.</p>`,
  });
  await audit({ userId: user.id, action: "auth.password_reset_requested", entity: "User", entityId: user.id });
}

export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  const record = await db.passwordResetToken.findUnique({ where: { tokenHash: sha256(input.token) } });
  if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    throw new DomainError("El enlace no es válido o ya expiró. Solicita uno nuevo.");
  }
  const passwordHash = await hashPassword(input.password);
  await db.$transaction([
    db.user.update({ where: { id: record.userId }, data: { passwordHash } }),
    db.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    // Cierra todas las sesiones abiertas: si alguien robó una, queda revocada.
    db.session.deleteMany({ where: { userId: record.userId } }),
  ]);
  await audit({ userId: record.userId, action: "auth.password_reset", entity: "User", entityId: record.userId });
}

export async function changePassword(userId: string, input: ChangePasswordInput): Promise<void> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    throw new DomainError("La contraseña actual no es correcta");
  }
  await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(input.password) } });
  await audit({ userId, action: "auth.password_changed", entity: "User", entityId: userId });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
