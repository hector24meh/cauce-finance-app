import { z } from "zod";

/**
 * Variables de entorno validadas al arrancar. Si falta algo crítico, la app falla
 * de inmediato con un mensaje claro en lugar de comportarse de forma impredecible.
 */
const schema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL es obligatoria"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().default("Cauce <no-reply@cauce.local>"),
  /** Sólo desarrollo/pruebas: guarda los correos como archivos JSON en esta carpeta en vez de enviarlos. */
  MAIL_OUTBOX_DIR: z.string().optional(),
  // Lectura de notificaciones bancarias en Gmail (opcional).
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /** 32 bytes en base64 para cifrar tokens de correo: openssl rand -base64 32 */
  EMAIL_TOKEN_KEY: z.string().optional(),
});

export const env = schema.parse(process.env);
export const isProduction = env.NODE_ENV === "production";

export const gmailConfigured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.EMAIL_TOKEN_KEY);
