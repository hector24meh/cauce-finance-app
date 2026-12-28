"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { scenarioSchema } from "@/schemas/scenario";
import { audit } from "@/services/audit-service";
import { runAction } from "@/features/shared";
import { type ActionResult, fail, fromZodError, ok } from "@/types/action";

export async function saveScenarioAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction("scenario.save", async () => {
    const user = await requireUser();
    const parsed = scenarioSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    const count = await db.financialScenario.count({ where: { userId: user.id } });
    if (count >= 50) return fail("Límite de 50 escenarios guardados");
    const s = await db.financialScenario.create({ data: { userId: user.id, ...parsed.data } });
    await audit({ userId: user.id, action: "create", entity: "FinancialScenario", entityId: s.id });
    revalidatePath("/flujo");
    revalidatePath("/proyecciones");
    return ok({ id: s.id }, "Escenario guardado");
  });
}

export async function deleteScenarioAction(id: string): Promise<ActionResult> {
  return runAction("scenario.delete", async () => {
    const user = await requireUser();
    const res = await db.financialScenario.deleteMany({ where: { id: z.string().cuid().parse(id), userId: user.id } });
    if (!res.count) return fail("Escenario no encontrado");
    revalidatePath("/flujo");
    revalidatePath("/proyecciones");
    return ok(undefined, "Escenario eliminado");
  });
}
