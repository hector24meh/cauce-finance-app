"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { categorySchema } from "@/schemas/category";
import { createCategory, deleteOrArchiveCategory, restoreCategory, updateCategory } from "@/services/category-service";
import { runAction } from "@/features/shared";
import { type ActionResult, fromZodError, ok } from "@/types/action";

const id = z.string().cuid();

export async function saveCategoryAction(categoryId: string | null, input: unknown): Promise<ActionResult> {
  return runAction("category.save", async () => {
    const user = await requireUser();
    const parsed = categorySchema.safeParse(input);
    if (!parsed.success) return fromZodError(parsed.error);
    if (categoryId) await updateCategory(user.id, id.parse(categoryId), parsed.data);
    else await createCategory(user.id, parsed.data);
    revalidatePath("/", "layout");
    return ok(undefined, categoryId ? "Categoría actualizada" : "Categoría creada");
  });
}

export async function deleteCategoryAction(categoryId: string): Promise<ActionResult> {
  return runAction("category.delete", async () => {
    const user = await requireUser();
    const result = await deleteOrArchiveCategory(user.id, id.parse(categoryId));
    revalidatePath("/", "layout");
    return ok(undefined, result === "deleted" ? "Categoría eliminada" : "La categoría tiene movimientos: se archivó");
  });
}

export async function restoreCategoryAction(categoryId: string): Promise<ActionResult> {
  return runAction("category.restore", async () => {
    const user = await requireUser();
    await restoreCategory(user.id, id.parse(categoryId));
    revalidatePath("/", "layout");
    return ok(undefined, "Categoría restaurada");
  });
}
