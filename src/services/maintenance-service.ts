import "server-only";
import { after } from "next/server";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { logger } from "@/lib/logger";
import { refreshNotifications } from "@/services/notification-engine";
import { materializeRecurring } from "@/services/recurring-service";
import { syncDueConnections } from "@/services/email-service";
import { db } from "@/lib/db";
import "@/services/notification-generators";

/**
 * Mantenimiento por usuario (genera recurrentes vencidos y avisos). Se ejecuta como máximo
 * cada 10 minutos por usuario, usando el mismo mecanismo atómico del rate limiting.
 * No requiere un cron externo; en despliegues grandes puede moverse a un job programado.
 */
export async function runMaintenance(userId: string, today: Date, options: { force?: boolean } = {}): Promise<void> {
  if (!options.force) {
    const slot = await consumeRateLimit(`maintenance:${userId}`, 1, 600);
    if (!slot.allowed) return;
  }
  try {
    await materializeRecurring(userId, today);
    // La sincronización de correo hace llamadas de red: se ejecuta después de responder.
    after(async () => {
      const user = await db.user.findUnique({ where: { id: userId }, select: { timezone: true } });
      await syncDueConnections(userId, user?.timezone ?? "America/Mexico_City").catch((error) => logger.warn("maintenance.email_sync_failed", { error }));
    });
    await refreshNotifications(userId, today);
  } catch (error) {
    logger.error("maintenance.failed", { error });
  }
}
