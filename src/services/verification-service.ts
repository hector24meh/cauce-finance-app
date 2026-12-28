import "server-only";
import { randomInt } from "node:crypto";
import { VERIFICATION } from "@/config/app";
import { db } from "@/lib/db";
import { safeEqual, sha256 } from "@/lib/auth/crypto";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { sendMail } from "@/lib/mailer";
import { audit } from "@/services/audit-service";
import { DomainError } from "@/types/action";

/** El hash incluye el id del usuario: el mismo código de dos usuarios produce hashes distintos. */
const hashCode = (userId: string, code: string) => sha256(`${userId}:${code}`);

/**
 * Genera un código de 6 dígitos (aleatorio criptográfico) e invalida los anteriores.
 * Devuelve el código en claro sólo para enviarlo; en la base queda únicamente su hash.
 */
export async function createVerificationCode(userId: string): Promise<string> {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await db.$transaction([
    db.emailVerificationCode.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: new Date() } }),
    db.emailVerificationCode.create({ data: { userId, codeHash: hashCode(userId, code), expiresAt: new Date(Date.now() + VERIFICATION.codeTtlMinutes * 60_000) } }),
  ]);
  return code;
}

function verificationEmail(name: string, code: string) {
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
  return {
    subject: `${spaced} es tu código para activar Cauce`,
    text: `Hola ${name},\n\nTu código para activar tu cuenta de Cauce es: ${spaced}\n\nVence en ${VERIFICATION.codeTtlMinutes} minutos. Si no creaste una cuenta, ignora este mensaje.`,
    html: `<div style="font-family:system-ui,sans-serif;color:#1d1f23;max-width:420px">
      <p>Hola ${name.replace(/[&<>"']/g, "")},</p>
      <p>Tu código para activar tu cuenta de Cauce es:</p>
      <p style="font-size:28px;font-weight:700;letter-spacing:6px;margin:16px 0">${spaced}</p>
      <p style="color:#6b7079">Vence en ${VERIFICATION.codeTtlMinutes} minutos. Si no creaste una cuenta, ignora este mensaje.</p>
    </div>`,
  };
}

export async function sendVerificationCode(userId: string, options: { skipCooldown?: boolean } = {}): Promise<{ cooldownSeconds: number }> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, name: true, emailVerifiedAt: true } });
  if (user.emailVerifiedAt) throw new DomainError("Tu correo ya está verificado");
  if (!options.skipCooldown) {
    const last = await db.emailVerificationCode.findFirst({ where: { userId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    const elapsed = last ? (Date.now() - last.createdAt.getTime()) / 1000 : Infinity;
    if (elapsed < VERIFICATION.resendCooldownSeconds) {
      throw new DomainError(`Espera ${Math.ceil(VERIFICATION.resendCooldownSeconds - elapsed)} s para pedir otro código`);
    }
  }
  const rl = await consumeRateLimit(`verify-send:${userId}`, VERIFICATION.maxSendsPerHour, 3600);
  if (!rl.allowed) throw new DomainError("Pediste demasiados códigos. Intenta en una hora.");
  const code = await createVerificationCode(userId);
  await sendMail({ to: user.email, ...verificationEmail(user.name, code) });
  return { cooldownSeconds: VERIFICATION.resendCooldownSeconds };
}

/** Valida el código: un solo uso, con expiración y máximo de intentos. */
export async function verifyEmailCode(userId: string, code: string): Promise<void> {
  const rl = await consumeRateLimit(`verify-check:${userId}`, 15, 15 * 60);
  if (!rl.allowed) throw new DomainError("Demasiados intentos. Espera unos minutos.");
  const current = await db.emailVerificationCode.findFirst({ where: { userId, consumedAt: null }, orderBy: { createdAt: "desc" } });
  if (!current) throw new DomainError("No hay un código activo. Pide uno nuevo.");
  if (current.expiresAt.getTime() < Date.now()) throw new DomainError("El código expiró. Pide uno nuevo.");
  if (current.attempts >= VERIFICATION.maxAttempts) throw new DomainError("Se agotaron los intentos de este código. Pide uno nuevo.");
  if (!safeEqual(current.codeHash, hashCode(userId, code))) {
    const updated = await db.emailVerificationCode.update({ where: { id: current.id }, data: { attempts: { increment: 1 } } });
    const left = VERIFICATION.maxAttempts - updated.attempts;
    throw new DomainError(left > 0 ? `Código incorrecto. Te quedan ${left} intento(s).` : "Código incorrecto. Se agotaron los intentos; pide uno nuevo.");
  }
  await db.$transaction([
    db.emailVerificationCode.update({ where: { id: current.id }, data: { consumedAt: new Date() } }),
    db.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } }),
  ]);
  await audit({ userId, action: "update", entity: "User", entityId: userId, metadata: { emailVerified: true } });
}
