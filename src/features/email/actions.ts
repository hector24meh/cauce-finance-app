"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { consumeRateLimit } from "@/lib/auth/rate-limit";
import { isValidISODate } from "@/lib/dates";
import { disconnectEmail, ingestRawEmail, registerFromEmail, RESCAN_DAYS, setMessagesStatus, syncEmailConnection, markEmailAsDuplicate, setConnectionSyncEnabled } from "@/services/email-service";
import { runAction } from "@/features/shared";
import { type ActionResult, fail, fromZodError, ok } from "@/types/action";

const id = z.string().cuid();
const refresh = () => revalidatePath("/", "layout");

const registerSchema = z
  .object({
    messageId: id,
    type: z.enum(["EXPENSE", "INCOME", "TRANSFER", "CARD_PAYMENT"]),
    accountId: id,
    destinationAccountId: id.nullable().optional().transform((v) => v ?? null),
    categoryId: id.nullable().optional().transform((v) => v ?? null),
    description: z.string().trim().min(2).max(200),
    amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).refine((v) => Number(v) > 0, "Monto no válido"),
    date: z.string().refine(isValidISODate, "Fecha no válida"),
  })
  .refine((v) => (v.type === "TRANSFER" || v.type === "CARD_PAYMENT" ? !!v.destinationAccountId : !!v.categoryId), {
    message: "Completa la categoría o la cuenta destino",
    path: ["categoryId"],
  });

export async function registerEmailAction(input: unknown): Promise<ActionResult> {
  return runAction("email.register", async () => {
    const user = await requireUser();
    const parsed = registerSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    await registerFromEmail(user.id, parsed.data);
    refresh();
    return ok(undefined, "Movimiento registrado como pendiente");
  });
}

export async function registerManyEmailAction(input: unknown): Promise<ActionResult<{ count: number; failed: number }>> {
  return runAction("email.register_many", async () => {
    const user = await requireUser();
    const parsed = z.array(registerSchema).min(1).max(200).safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    let count = 0;
    let failed = 0;
    for (const row of parsed.data) {
      try {
        await registerFromEmail(user.id, row);
        count++;
      } catch {
        failed++;
      }
    }
    refresh();
    return ok({ count, failed }, `${count} movimiento(s) registrado(s)${failed ? `, ${failed} con error` : ""}`);
  });
}

export async function setEmailStatusAction(ids: string[], status: "IGNORED" | "PENDING_REVIEW"): Promise<ActionResult> {
  return runAction("email.status", async () => {
    const user = await requireUser();
    const parsed = z.object({ ids: z.array(id).min(1).max(200), status: z.enum(["IGNORED", "PENDING_REVIEW"]) }).safeParse({ ids, status });
    if (!parsed.success) return fromZodError(parsed.error);
    const n = await setMessagesStatus(user.id, parsed.data.ids, parsed.data.status);
    refresh();
    return ok(undefined, status === "IGNORED" ? `${n} notificación(es) ignorada(s)` : `${n} notificación(es) restaurada(s)`);
  });
}

const lookbackSchema = z.union([z.literal(RESCAN_DAYS[0]), z.literal(RESCAN_DAYS[1])]).optional();

/** Sincroniza lo nuevo o, con `lookbackDays`, vuelve a revisar ese periodo (90 días o 1 año). */
export async function syncEmailAction(connectionId: string, lookbackDays?: number): Promise<ActionResult> {
  return runAction("email.sync", async () => {
    const user = await requireUser();
    const rl = await consumeRateLimit(`email-sync:${user.id}`, 10, 3600);
    if (!rl.allowed) return fail("Demasiadas sincronizaciones; intenta más tarde.");
    const c = await syncEmailConnection(user.id, id.parse(connectionId), user.timezone, { lookbackDays: lookbackSchema.parse(lookbackDays) });
    refresh();
    return ok(undefined, `${c.scanned} correo(s) revisado(s): ${c.created} movimiento(s) nuevo(s)`);
  });
}

export async function disconnectEmailAction(connectionId: string, deleteData = false): Promise<ActionResult> {
  return runAction("email.disconnect", async () => {
    const user = await requireUser();
    const { provider, deleted } = await disconnectEmail(user.id, id.parse(connectionId), { deleteData: z.boolean().parse(deleteData) });
    refresh();
    const removed = deleteData ? ` Se borraron ${deleted} aviso(s) descargados.` : "";
    return ok(undefined, (provider === "OUTLOOK" ? "Outlook desconectado. Retira también el permiso en tu cuenta Microsoft." : "Gmail desconectado y acceso revocado.") + removed);
  });
}

export async function setConnectionSyncAction(connectionId: string, enabled: boolean): Promise<ActionResult> {
  return runAction("email.sync_toggle", async () => {
    const user = await requireUser();
    await setConnectionSyncEnabled(user.id, id.parse(connectionId), z.boolean().parse(enabled));
    refresh();
    return ok(undefined, enabled ? "Sincronización automática activada" : "Sincronización automática pausada");
  });
}

export async function markEmailDuplicateAction(messageId: string, transactionId: string): Promise<ActionResult> {
  return runAction("email.duplicate", async () => {
    const user = await requireUser();
    const linked = await markEmailAsDuplicate(user.id, id.parse(messageId), id.parse(transactionId));
    refresh();
    return ok(undefined, linked ? "Vinculado al movimiento existente; no se creó otro" : "Marcado como duplicado");
  });
}

/** Correo pegado como texto (para proveedores sin conexión o pruebas rápidas). */
export async function pasteEmailAction(input: unknown): Promise<ActionResult<{ status: string; reason?: string }>> {
  return runAction("email.paste", async () => {
    const user = await requireUser();
    const parsed = z.object({
      from: z.string().trim().email("Correo del remitente no válido").max(254),
      subject: z.string().trim().max(300),
      body: z.string().trim().min(10, "Pega el contenido del correo").max(20000),
      receivedAt: z.string().refine(isValidISODate, "Fecha no válida"),
    }).safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    const { from, subject, body, receivedAt } = parsed.data;
    // Se construye un mensaje RFC 822 mínimo para reutilizar el mismo lector.
    const raw = [`From: ${from}`, `Subject: ${subject.replace(/[\r\n]/g, " ")}`, `Date: ${new Date(`${receivedAt}T12:00:00-06:00`).toUTCString()}`, `Message-ID: <pegado-${Date.now()}@cauce.local>`, "Content-Type: text/plain; charset=utf-8", "", body].join("\r\n");
    const r = await ingestRawEmail(user.id, raw, "UPLOAD", { timeZone: user.timezone });
    refresh();
    const messages = { created: "Notificación agregada a la bandeja", ignored: `Se descartó: ${r.reason}`, duplicate: "Ya estaba en la bandeja", not_bank: "El remitente no es un banco reconocido" } as const;
    return ok({ status: r.status, reason: r.reason }, messages[r.status]);
  });
}
