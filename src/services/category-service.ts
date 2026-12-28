import "server-only";
import { DEFAULT_CATEGORIES } from "@/config/default-categories";
import { db, type TxClient } from "@/lib/db";
import { audit } from "@/services/audit-service";
import { DomainError } from "@/types/action";
import type { CategoryInput } from "@/schemas/category";

/** Crea el catálogo inicial de categorías y subcategorías para un usuario nuevo. */
export async function seedDefaultCategories(userId: string, client: TxClient | typeof db = db): Promise<void> {
  for (const c of DEFAULT_CATEGORIES) {
    await client.category.create({
      data: {
        userId,
        name: c.name,
        kind: c.kind,
        color: c.color,
        icon: c.icon,
        isEssential: c.isEssential ?? false,
        isSystem: c.isSystem ?? false,
        subcategories: { create: (c.subcategories ?? []).map((name) => ({ userId, name })) },
      },
    });
  }
}


export async function listCategories(userId: string, options: { includeArchived?: boolean } = {}) {
  return db.category.findMany({
    where: { userId, ...(options.includeArchived ? {} : { archived: false }) },
    include: {
      subcategories: { where: options.includeArchived ? {} : { archived: false }, orderBy: { name: "asc" } },
      _count: { select: { transactions: true } },
    },
    orderBy: [{ kind: "asc" }, { name: "asc" }],
  });
}

export async function createCategory(userId: string, input: CategoryInput) {
  const created = await db.category.create({
    data: {
      userId,
      name: input.name,
      kind: input.kind,
      color: input.color,
      icon: input.icon,
      isEssential: input.kind === "EXPENSE" && input.isEssential,
      subcategories: { create: [...new Set(input.subcategories)].map((name) => ({ userId, name })) },
    },
  });
  await audit({ userId, action: "create", entity: "Category", entityId: created.id });
  return created;
}

/**
 * Actualiza la categoría y sincroniza subcategorías por nombre: las nuevas se crean,
 * las retiradas se archivan si tienen movimientos (o se eliminan si no).
 */
export async function updateCategory(userId: string, id: string, input: CategoryInput) {
  const current = await db.category.findFirst({ where: { id, userId }, include: { subcategories: true } });
  if (!current) throw new DomainError("Categoría no encontrada");
  if (current.kind !== input.kind) {
    const used = await db.transaction.count({ where: { userId, categoryId: id } });
    if (used) throw new DomainError("No se puede cambiar el tipo de una categoría con movimientos");
  }
  const wanted = new Set(input.subcategories);
  await db.$transaction(async (tx) => {
    await tx.category.update({
      where: { id },
      data: {
        name: current.isSystem ? current.name : input.name,
        kind: input.kind,
        color: input.color,
        icon: input.icon,
        isEssential: input.kind === "EXPENSE" && input.isEssential,
      },
    });
    for (const sub of current.subcategories) {
      if (wanted.has(sub.name)) {
        if (sub.archived) await tx.subcategory.update({ where: { id: sub.id }, data: { archived: false } });
        wanted.delete(sub.name);
        continue;
      }
      const used = await tx.transaction.count({ where: { userId, subcategoryId: sub.id } });
      if (used) await tx.subcategory.update({ where: { id: sub.id }, data: { archived: true } });
      else await tx.subcategory.delete({ where: { id: sub.id } });
    }
    if (wanted.size) {
      await tx.subcategory.createMany({ data: [...wanted].map((name) => ({ userId, categoryId: id, name })) });
    }
  });
  await audit({ userId, action: "update", entity: "Category", entityId: id });
}

/** Elimina si no tiene uso; si tiene movimientos o presupuestos, la archiva. */
export async function deleteOrArchiveCategory(userId: string, id: string): Promise<"deleted" | "archived"> {
  const category = await db.category.findFirst({ where: { id, userId } });
  if (!category) throw new DomainError("Categoría no encontrada");
  if (category.isSystem) throw new DomainError("Esta categoría la usa el sistema y no puede eliminarse");
  const [tx, rec] = await Promise.all([
    db.transaction.count({ where: { userId, categoryId: id } }),
    db.recurringTransaction.count({ where: { userId, categoryId: id } }),
  ]);
  if (tx || rec) {
    await db.category.update({ where: { id }, data: { archived: true } });
    await audit({ userId, action: "update", entity: "Category", entityId: id, metadata: { archived: true } });
    return "archived";
  }
  await db.category.delete({ where: { id } });
  await audit({ userId, action: "delete", entity: "Category", entityId: id });
  return "deleted";
}

export async function restoreCategory(userId: string, id: string) {
  await db.category.updateMany({ where: { id, userId }, data: { archived: false } });
}
