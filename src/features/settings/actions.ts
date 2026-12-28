"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { profileSchema } from "@/schemas/settings";
import { audit } from "@/services/audit-service";
import { runAction } from "@/features/shared";
import { type ActionResult, fromZodError, ok } from "@/types/action";

export async function updateProfileAction(input: unknown): Promise<ActionResult> {
  return runAction("settings.profile", async () => {
    const user = await requireUser();
    const parsed = profileSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    await db.user.update({ where: { id: user.id }, data: parsed.data });
    await audit({ userId: user.id, action: "update", entity: "User", entityId: user.id, metadata: { fields: ["name", "timezone"] } });
    revalidatePath("/", "layout");
    return ok(undefined, "Perfil actualizado");
  });
}

const componentSchema = z.object({ weight: z.number().min(0).max(100), bad: z.number().finite(), good: z.number().finite() }).refine((c) => c.bad !== c.good, "Los umbrales deben ser distintos");
const scoreConfigSchema = z.object({
  savingsRate: componentSchema, debtService: componentSchema, liquidity: componentSchema, emergencyFund: componentSchema,
  budgetAdherence: componentSchema, incomeStability: componentSchema, netWorthTrend: componentSchema,
}).refine((c) => Object.values(c).some((x) => x.weight > 0), "Al menos un componente debe tener peso");

export async function saveScoreConfigAction(input: unknown): Promise<ActionResult> {
  return runAction("settings.score", async () => {
    const user = await requireUser();
    if (input === null) {
      await db.user.update({ where: { id: user.id }, data: { scoreConfig: Prisma.DbNull } });
      revalidatePath("/", "layout");
      return ok(undefined, "Configuración restablecida");
    }
    const parsed = scoreConfigSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    await db.user.update({ where: { id: user.id }, data: { scoreConfig: parsed.data } });
    await audit({ userId: user.id, action: "update", entity: "User", entityId: user.id, metadata: { fields: ["scoreConfig"] } });
    revalidatePath("/", "layout");
    return ok(undefined, "Configuración del puntaje guardada");
  });
}
