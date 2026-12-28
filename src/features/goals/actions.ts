"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { contributionSchema, goalSchema } from "@/schemas/goal";
import { addContribution, createGoal, deleteContribution, deleteGoal, syncGoalStatus, updateGoal } from "@/services/goal-service";
import { runAction } from "@/features/shared";
import { type ActionResult, fromZodError, ok } from "@/types/action";

const id = z.string().cuid();

export async function saveGoalAction(goalId: string | null, input: unknown): Promise<ActionResult> {
  return runAction("goal.save", async () => {
    const user = await requireUser();
    const parsed = goalSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    if (goalId) {
      await updateGoal(user.id, id.parse(goalId), parsed.data);
      await syncGoalStatus(user.id, goalId);
    } else await createGoal(user.id, parsed.data);
    revalidatePath("/", "layout");
    return ok(undefined, goalId ? "Meta actualizada" : "Meta creada");
  });
}

export async function deleteGoalAction(goalId: string): Promise<ActionResult> {
  return runAction("goal.delete", async () => {
    const user = await requireUser();
    await deleteGoal(user.id, id.parse(goalId));
    revalidatePath("/", "layout");
    return ok(undefined, "Meta eliminada");
  });
}

export async function addContributionAction(input: unknown): Promise<ActionResult> {
  return runAction("goal.contribute", async () => {
    const user = await requireUser();
    const parsed = contributionSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    await addContribution(user.id, parsed.data);
    revalidatePath("/", "layout");
    return ok(undefined, parsed.data.direction === "withdrawal" ? "Retiro registrado" : "Aportación registrada");
  });
}

export async function deleteContributionAction(contributionId: string): Promise<ActionResult> {
  return runAction("goal.contribution.delete", async () => {
    const user = await requireUser();
    await deleteContribution(user.id, id.parse(contributionId));
    revalidatePath("/", "layout");
    return ok(undefined, "Aportación eliminada");
  });
}
