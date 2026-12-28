"use client";

import { useState } from "react";
import { Controller } from "react-hook-form";
import { ArchiveRestore, Loader2, MoreHorizontal, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { ACCOUNT_COLORS } from "@/components/accounts/account-form-dialog";
import { deleteCategoryAction, restoreCategoryAction, saveCategoryAction } from "@/features/categories/actions";
import { useActionForm } from "@/hooks/use-action-form";
import { categorySchema, type CategoryInput } from "@/schemas/category";

export interface CategoryRowDTO {
  id: string;
  name: string;
  kind: "INCOME" | "EXPENSE";
  color: string;
  icon: string;
  isEssential: boolean;
  isSystem: boolean;
  archived: boolean;
  transactionCount: number;
  subcategories: string[];
}

const COLORS = [...ACCOUNT_COLORS, "#C8679A", "#2A9D8F", "#D4A017", "#9B4D4D"];

function CategoryDialog({ open, onOpenChange, category }: { open: boolean; onOpenChange: (o: boolean) => void; category: CategoryRowDTO | null }) {
  const [newSub, setNewSub] = useState("");
  const defaults: CategoryInput = category
    ? { name: category.name, kind: category.kind, color: category.color, icon: category.icon, isEssential: category.isEssential, subcategories: category.subcategories }
    : { name: "", kind: "EXPENSE", color: COLORS[0], icon: "circle", isEssential: false, subcategories: [] };
  const { form, submit, isPending, errors } = useActionForm<CategoryInput>({
    schema: categorySchema as never,
    defaultValues: defaults,
    action: (v) => saveCategoryAction(category?.id ?? null, v),
    onSuccess: () => onOpenChange(false),
  });
  const subs = form.watch("subcategories");
  const kind = form.watch("kind");

  function addSub() {
    const name = newSub.trim();
    if (!name || subs.includes(name)) return;
    form.setValue("subcategories", [...subs, name], { shouldDirty: true });
    setNewSub("");
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (o) form.reset(defaults); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{category ? "Editar categoría" : "Nueva categoría"}</DialogTitle>
          <DialogDescription>Las subcategorías retiradas con movimientos se archivan para conservar el historial.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <div className="grid grid-cols-[1fr_140px] gap-3">
            <FormRow label="Nombre" htmlFor="c-name" error={errors.name?.message}>
              <Input id="c-name" disabled={category?.isSystem} {...form.register("name")} />
            </FormRow>
            <FormRow label="Tipo" htmlFor="c-kind">
              <Controller control={form.control} name="kind" render={({ field }) => (
                <SelectField id="c-kind" value={field.value} onChange={(v) => field.onChange(v)} disabled={!!category?.transactionCount} options={[{ value: "EXPENSE", label: "Gasto" }, { value: "INCOME", label: "Ingreso" }]} />
              )} />
            </FormRow>
          </div>
          {kind === "EXPENSE" && (
            <label className="flex items-start gap-2.5 text-sm">
              <Controller control={form.control} name="isEssential" render={({ field }) => <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" />} />
              <span>Gasto esencial<span className="block text-xs text-muted-foreground">Se usa para calcular la cobertura del fondo de emergencia y la capacidad de ahorro.</span></span>
            </label>
          )}
          <FormRow label="Color" htmlFor="c-color">
            <Controller control={form.control} name="color" render={({ field }) => (
              <div id="c-color" role="radiogroup" aria-label="Color" className="flex flex-wrap gap-2">
                {COLORS.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={field.value === c} aria-label={c} onClick={() => field.onChange(c)} className="size-6 rounded-full ring-offset-2 ring-offset-background aria-checked:ring-2 aria-checked:ring-foreground" style={{ backgroundColor: c }} />
                ))}
              </div>
            )} />
          </FormRow>
          <FormRow label="Subcategorías" htmlFor="c-sub">
            <div className="flex gap-2">
              <Input id="c-sub" value={newSub} onChange={(e) => setNewSub(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSub(); } }} placeholder="Agregar subcategoría" />
              <Button type="button" variant="outline" onClick={addSub} aria-label="Agregar"><Plus /></Button>
            </div>
            {subs.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {subs.map((s) => (
                  <li key={s}>
                    <Badge variant="secondary" className="gap-1 pr-1">
                      {s}
                      <button type="button" aria-label={`Quitar ${s}`} onClick={() => form.setValue("subcategories", subs.filter((x) => x !== s), { shouldDirty: true })} className="rounded p-0.5 hover:bg-background">
                        <X className="size-3" />
                      </button>
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </FormRow>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{isPending && <Loader2 className="animate-spin" />} Guardar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CategoryManager({ categories }: { categories: CategoryRowDTO[] }) {
  const [editing, setEditing] = useState<CategoryRowDTO | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<CategoryRowDTO | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const groups = [
    { kind: "EXPENSE" as const, title: "Gastos" },
    { kind: "INCOME" as const, title: "Ingresos" },
  ];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Checkbox checked={showArchived} onCheckedChange={(c) => setShowArchived(c === true)} /> Mostrar archivadas
        </label>
        <Button onClick={() => setEditing(null)}><Plus /> Nueva categoría</Button>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        {groups.map((g) => (
          <div key={g.kind} className="overflow-hidden rounded-lg border">
            <p className="border-b bg-subtle px-4 py-2 text-xs font-medium text-muted-foreground uppercase">{g.title}</p>
            <ul className="divide-y">
              {categories.filter((c) => c.kind === g.kind && (showArchived || !c.archived)).map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: c.color }} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium">
                      <span className="truncate">{c.name}</span>
                      {c.isEssential && <Badge variant="outline">Esencial</Badge>}
                      {c.isSystem && <Badge variant="outline">Sistema</Badge>}
                      {c.archived && <Badge variant="secondary">Archivada</Badge>}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{c.subcategories.join(" · ") || "Sin subcategorías"}</p>
                  </div>
                  <span className="hidden text-xs text-muted-foreground tabular sm:inline">{c.transactionCount} mov.</span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Acciones de ${c.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setEditing(c)}><Pencil /> Editar</DropdownMenuItem>
                      {c.archived ? (
                        <DropdownMenuItem onSelect={async () => { const r = await restoreCategoryAction(c.id); if (r.ok) toast.success(r.message); else toast.error(r.error); }}><ArchiveRestore /> Restaurar</DropdownMenuItem>
                      ) : !c.isSystem && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(c)}><Trash2 /> Eliminar</DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <CategoryDialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} category={editing ?? null} />
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`¿Eliminar "${deleting?.name}"?`}
        description={deleting?.transactionCount ? `Tiene ${deleting.transactionCount} movimientos: se archivará para conservar el historial.` : "La categoría se eliminará definitivamente."}
        confirmLabel={deleting?.transactionCount ? "Archivar" : "Eliminar"}
        onConfirm={async () => { const r = await deleteCategoryAction(deleting!.id); if (r.ok) toast.success(r.message); else toast.error(r.error); return r.ok; }}
      />
    </div>
  );
}
