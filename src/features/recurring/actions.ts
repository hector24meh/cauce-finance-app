"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getUserContext } from "@/lib/auth/context";
import { requireUser } from "@/lib/auth/session";
import { recurringSchema } from "@/schemas/recurring";
import { createRecurring, deleteRecurring, materializeRecurring, updateRecurring } from "@/services/recurring-service";
import { runAction } from "@/features/shared";
import { type ActionResult, fromZodError, ok } from "@/types/action";

const id = z.string().cuid();

export async function saveRecurringAction(ruleId: string | null, input: unknown): Promise<ActionResult> {
  return runAction("recurring.save", async () => {
    const user = await requireUser();
    const parsed = recurringSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    if (ruleId) await updateRecurring(user.id, id.parse(ruleId), parsed.data);
    else await createRecurring(user.id, parsed.data);
    revalidatePath("/", "layout");
    return ok(undefined, ruleId ? "Regla actualizada" : "Regla creada");
  });
}

export async function deleteRecurringAction(ruleId: string): Promise<ActionResult> {
  return runAction("recurring.delete", async () => {
    const user = await requireUser();
    await deleteRecurring(user.id, id.parse(ruleId));
    revalidatePath("/", "layout");
    return ok(undefined, "Regla eliminada; los movimientos generados se conservan");
  });
}

export async function generateDueAction(): Promise<ActionResult<{ created: number }>> {
  return runAction("recurring.generate", async () => {
    const { user, today } = await getUserContext();
    const created = await materializeRecurring(user.id, today);
    revalidatePath("/", "layout");
    return ok({ created }, created ? `${created} movimiento(s) pendiente(s) generado(s)` : "No hay movimientos por generar");
  });
}
