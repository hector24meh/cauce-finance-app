import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Cifrado simétrico autenticado (AES-256-GCM) para secretos en reposo, como los tokens de
 * acceso a correo. Formato: v1.<iv>.<tag>.<ciphertext> en base64url.
 * La llave (32 bytes en base64) vive en EMAIL_TOKEN_KEY y nunca en la base de datos.
 */
function key(raw: string | undefined): Buffer {
  if (!raw) throw new Error("EMAIL_TOKEN_KEY no está configurada");
  const k = Buffer.from(raw, "base64");
  if (k.length !== 32) throw new Error("EMAIL_TOKEN_KEY debe ser de 32 bytes en base64");
  return k;
}

export function seal(plaintext: string, rawKey = process.env.EMAIL_TOKEN_KEY): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(rawKey), iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function open(sealed: string, rawKey = process.env.EMAIL_TOKEN_KEY): string {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Formato de secreto no válido");
  const decipher = createDecipheriv("aes-256-gcm", key(rawKey), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export function hasSecretKey(): boolean {
  try {
    key(process.env.EMAIL_TOKEN_KEY);
    return true;
  } catch {
    return false;
  }
}
