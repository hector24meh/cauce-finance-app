"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { budgetSchema } from "@/schemas/budget";
import { createBudget, deleteBudget, duplicateBudget, updateBudget } from "@/services/budget-service";
import { runAction } from "@/features/shared";
import { type ActionResult, fromZodError, ok } from "@/types/action";

const id = z.string().cuid();

export async function saveBudgetAction(budgetId: string | null, input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction("budget.save", async () => {
    const user = await requireUser();
    const parsed = budgetSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    let resultId = budgetId;
    if (budgetId) await updateBudget(user.id, id.parse(budgetId), parsed.data);
    else resultId = (await createBudget(user.id, parsed.data)).id;
    revalidatePath("/", "layout");
    return ok({ id: resultId! }, budgetId ? "Presupuesto actualizado" : "Presupuesto creado");
  });
}

export async function duplicateBudgetAction(sourceId: string, year: number, month: number): Promise<ActionResult<{ id: string }>> {
  return runAction("budget.duplicate", async () => {
    const user = await requireUser();
    const target = z.object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12) }).parse({ year, month });
    const b = await duplicateBudget(user.id, id.parse(sourceId), target);
    revalidatePath("/", "layout");
    return ok({ id: b.id }, "Presupuesto duplicado");
  });
}

export async function deleteBudgetAction(budgetId: string): Promise<ActionResult> {
  return runAction("budget.delete", async () => {
    const user = await requireUser();
    await deleteBudget(user.id, id.parse(budgetId));
    revalidatePath("/", "layout");
    return ok(undefined, "Presupuesto eliminado");
  });
}
