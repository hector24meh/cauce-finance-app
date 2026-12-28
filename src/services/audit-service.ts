import type { Prisma } from "@prisma/client";
import { db, type TxClient } from "@/lib/db";
import { logger } from "@/lib/logger";

export type AuditAction =
  | "auth.register"
  | "auth.login"
  | "auth.login_failed"
  | "auth.logout"
  | "auth.password_reset_requested"
  | "auth.password_reset"
  | "auth.password_changed"
  | "create"
  | "update"
  | "delete"
  | "import"
  | "export";

/**
 * Bitácora de auditoría. Nunca debe recibir contraseñas, tokens ni datos de tarjeta;
 * los metadatos se limitan a identificadores y nombres de campos modificados.
 */
export async function audit(
  entry: { userId: string | null; action: AuditAction; entity: string; entityId?: string; metadata?: Prisma.InputJsonValue },
  client: TxClient | typeof db = db,
): Promise<void> {
  try {
    await client.auditLog.create({ data: entry });
  } catch (error) {
    // La auditoría no debe tumbar la operación principal, pero sí dejar rastro.
    logger.error("audit.write_failed", { action: entry.action, entity: entry.entity, error });
  }
}
