"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { deleteReadNotifications, markNotificationsRead, savePreferences } from "@/services/notification-service";
import { type ActionResult, fail, ok } from "@/types/action";

export async function markNotificationsReadAction(ids?: string[]): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = z.array(z.string().cuid()).max(500).optional().safeParse(ids);
  if (!parsed.success) return fail("Solicitud inválida");
  await markNotificationsRead(user.id, parsed.data);
  revalidatePath("/", "layout");
  return ok(undefined);
}

const prefSchema = z.array(
  z.object({
    type: z.enum(["UPCOMING_PAYMENT", "UPCOMING_INCOME", "BUDGET_EXCEEDED", "BUDGET_THRESHOLD", "CARD_DUE", "LOAN_PAYMENT", "GOAL_ACHIEVED", "UNUSUAL_EXPENSE", "LOW_BALANCE_PROJECTED"]),
    enabled: z.boolean(),
    leadDays: z.coerce.number().int().min(0).max(30),
  }),
);

export async function savePreferencesAction(input: unknown): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = prefSchema.safeParse(input);
  if (!parsed.success) return fail("Preferencias inválidas");
  await savePreferences(user.id, parsed.data);
  revalidatePath("/notificaciones");
  return ok(undefined, "Preferencias guardadas");
}

export async function deleteReadNotificationsAction(): Promise<ActionResult> {
  const user = await requireUser();
  await deleteReadNotifications(user.id);
  revalidatePath("/", "layout");
  return ok(undefined, "Notificaciones leídas eliminadas");
}
