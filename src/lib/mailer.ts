import "server-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
import { env, isProduction } from "@/config/env";
import { logger } from "@/lib/logger";

interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Modo de entrega efectivo (la UI lo usa para explicar dónde llegó el código en desarrollo). */
export function mailDeliveryMode(): "smtp" | "outbox" | "console" | "disabled" {
  // El buzón local es una elección explícita (desarrollo y pruebas E2E): tiene prioridad sobre SMTP
  // para que una batería de pruebas nunca envíe correos reales a direcciones ficticias.
  if (env.MAIL_OUTBOX_DIR) return "outbox";
  if (env.SMTP_HOST) return "smtp";
  return isProduction ? "disabled" : "console";
}

/**
 * Envío de correo. Con MAIL_OUTBOX_DIR, cada mensaje se guarda como JSON en esa carpeta (desarrollo y
 * pruebas E2E) aunque haya SMTP. Si no, se usa SMTP. Sin ninguno de los dos:
 *  - en desarrollo, se imprime en la consola del servidor;
 *  - en producción, se registra un error (el envío es obligatorio para activar cuentas).
 */
export async function sendMail(message: MailMessage): Promise<void> {
  const mode = mailDeliveryMode();
  if (mode === "smtp") {
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
    });
    await transport.sendMail({ from: env.SMTP_FROM, ...message });
    return;
  }
  if (mode === "outbox") {
    if (isProduction) logger.warn("mail.outbox_in_production", {});
    const dir = path.resolve(env.MAIL_OUTBOX_DIR!);
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`);
    await writeFile(file, JSON.stringify({ ...message, sentAt: new Date().toISOString() }, null, 2), "utf8");
    return;
  }
  if (mode === "disabled") {
    logger.error("mail.not_configured", { subject: message.subject });
    return;
  }
  console.info(`\n[correo de desarrollo] Para: ${message.to}\nAsunto: ${message.subject}\n\n${message.text}\n`);
}
