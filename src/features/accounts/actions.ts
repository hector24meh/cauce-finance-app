"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { accountSchema } from "@/schemas/account";
import { createAccount, deleteAccount, setAccountStatus, updateAccount } from "@/services/account-service";
import { runAction } from "@/features/shared";
import { fromZodError, ok, type ActionResult } from "@/types/action";

const id = z.string().cuid();

function refresh() {
  revalidatePath("/", "layout");
}

export async function createAccountAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction("account.create", async () => {
    const user = await requireUser();
    const parsed = accountSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    const account = await createAccount(user.id, parsed.data);
    refresh();
    return ok({ id: account.id }, "Cuenta creada");
  });
}

export async function updateAccountAction(accountId: string, input: unknown): Promise<ActionResult> {
  return runAction("account.update", async () => {
    const user = await requireUser();
    const parsed = accountSchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    await updateAccount(user.id, id.parse(accountId), parsed.data);
    refresh();
    return ok(undefined, "Cuenta actualizada");
  });
}

export async function setAccountStatusAction(accountId: string, status: "ACTIVE" | "ARCHIVED"): Promise<ActionResult> {
  return runAction("account.status", async () => {
    const user = await requireUser();
    await setAccountStatus(user.id, id.parse(accountId), z.enum(["ACTIVE", "ARCHIVED"]).parse(status));
    refresh();
    return ok(undefined, status === "ARCHIVED" ? "Cuenta archivada" : "Cuenta reactivada");
  });
}

export async function deleteAccountAction(accountId: string): Promise<ActionResult> {
  return runAction("account.delete", async () => {
    const user = await requireUser();
    await deleteAccount(user.id, id.parse(accountId));
    refresh();
    return ok(undefined, "Cuenta eliminada");
  });
}
