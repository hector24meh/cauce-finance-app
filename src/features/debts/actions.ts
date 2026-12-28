"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { debtPaymentSchema, debtSchema } from "@/schemas/debt";
import { createDebt, deleteDebt, deleteDebtPayment, registerDebtPayment, suggestSplit, updateDebt } from "@/services/debt-service";
import { runAction } from "@/features/shared";
import { type ActionResult, fromZodError, ok } from "@/types/action";

const id = z.string().cuid();

export async function saveDebtAction(debtId: string | null, input: unknown): Promise<ActionResult> {
  return runAction("debt.save", async () => {
    const user = await requireUser();
    const parsed = debtSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    if (debtId) await updateDebt(user.id, id.parse(debtId), parsed.data);
    else await createDebt(user.id, parsed.data);
    revalidatePath("/", "layout");
    return ok(undefined, debtId ? "Deuda actualizada" : "Deuda registrada");
  });
}

export async function deleteDebtAction(debtId: string): Promise<ActionResult> {
  return runAction("debt.delete", async () => {
    const user = await requireUser();
    await deleteDebt(user.id, id.parse(debtId));
    revalidatePath("/", "layout");
    return ok(undefined, "Deuda eliminada");
  });
}

export async function registerDebtPaymentAction(input: unknown): Promise<ActionResult> {
  return runAction("debt.payment", async () => {
    const user = await requireUser();
    const parsed = debtPaymentSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    await registerDebtPayment(user.id, parsed.data);
    revalidatePath("/", "layout");
    return ok(undefined, "Pago registrado");
  });
}

export async function deleteDebtPaymentAction(paymentId: string): Promise<ActionResult> {
  return runAction("debt.payment.delete", async () => {
    const user = await requireUser();
    await deleteDebtPayment(user.id, id.parse(paymentId));
    revalidatePath("/", "layout");
    return ok(undefined, "Pago eliminado");
  });
}

export async function suggestSplitAction(debtId: string, amount: string, isExtra: boolean): Promise<ActionResult<{ principal: string; interest: string }>> {
  return runAction("debt.split", async () => {
    const user = await requireUser();
    const a = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/).parse(amount);
    const s = await suggestSplit(user.id, id.parse(debtId), a, isExtra);
    return ok({ principal: s.principal.toFixed(2), interest: s.interest.toFixed(2) });
  });
}
