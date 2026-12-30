"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { runAction } from "@/features/shared";
import { ONBOARDING_STEPS } from "@/config/onboarding";
import { finishOnboarding, onboardingDataSchema, reopenOnboarding, saveOnboardingProgress, setTourStatus } from "@/services/onboarding-service";
import { type ActionResult, ok } from "@/types/action";

export async function saveOnboardingStepAction(step: string, patch: unknown = {}): Promise<ActionResult> {
  return runAction("onboarding.save", async () => {
    const user = await requireUser();
    await saveOnboardingProgress(user.id, z.enum(ONBOARDING_STEPS).parse(step), onboardingDataSchema.parse(patch));
    return ok(undefined);
  });
}

export async function finishOnboardingAction(): Promise<ActionResult> {
  return runAction("onboarding.finish", async () => {
    const user = await requireUser();
    await finishOnboarding(user.id);
    revalidatePath("/", "layout");
    return ok(undefined, "¡Listo! Tu configuración quedó guardada");
  });
}

export async function reopenOnboardingAction(): Promise<ActionResult> {
  return runAction("onboarding.reopen", async () => {
    const user = await requireUser();
    await reopenOnboarding(user.id);
    return ok(undefined);
  });
}

export async function setTourStatusAction(status: "completed" | "dismissed" | "reset"): Promise<ActionResult> {
  return runAction("tour.status", async () => {
    const user = await requireUser();
    await setTourStatus(user.id, z.enum(["completed", "dismissed", "reset"]).parse(status));
    return ok(undefined);
  });
}
