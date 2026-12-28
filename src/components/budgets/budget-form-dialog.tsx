"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Controller, useFieldArray } from "react-hook-form";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { saveBudgetAction } from "@/features/budgets/actions";
import { useActionForm } from "@/hooks/use-action-form";
import { formatMoney } from "@/lib/format";
import { sumBy } from "@/lib/money";
import { budgetSchema, type BudgetInput } from "@/schemas/budget";

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

export interface BudgetFormInitial {
  id?: string;
  values: BudgetInput;
}

export function BudgetFormDialog({
  initial,
  categories,
  trigger,
  title,
}: {
  initial: BudgetFormInitial;
  categories: { id: string; name: string; color: string }[];
  trigger: ReactNode;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { form, submit, isPending, errors } = useActionForm<BudgetInput, { id: string }>({
    schema: budgetSchema as never,
    defaultValues: initial.values,
    action: (v) => saveBudgetAction(initial.id ?? null, v),
    onSuccess: () => {
      setOpen(false);
      const v = form.getValues();
      router.replace(`/presupuestos?period=${v.period}&year=${v.year}${v.period === "MONTHLY" ? `&month=${v.month}` : ""}`);
    },
  });
  const items = useFieldArray({ control: form.control, name: "items" });
  const period = form.watch("period");
  const watched = form.watch("items");
  const used = new Set(watched.map((i) => i.categoryId));
  const itemsTotal = sumBy(watched.filter((i) => /^\d+(\.\d{1,2})?$/.test(i.limit)), (i) => i.limit);

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) form.reset(initial.values); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>El consumo se calcula con el gasto neto (egresos − reembolsos) de cada categoría en el periodo.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <FormRow label="Nombre" htmlFor="b-name" error={errors.name?.message} className="sm:col-span-3">
              <Input id="b-name" {...form.register("name")} />
            </FormRow>
            <FormRow label="Periodo" htmlFor="b-period">
              <Controller control={form.control} name="period" render={({ field }) => (
                <SelectField id="b-period" value={field.value} onChange={(v) => { field.onChange(v); form.setValue("month", v === "ANNUAL" ? 0 : form.getValues("month") || 1); }} options={[{ value: "MONTHLY", label: "Mensual" }, { value: "ANNUAL", label: "Anual" }]} />
              )} />
            </FormRow>
            <FormRow label="Año" htmlFor="b-year" error={errors.year?.message}>
              <Input id="b-year" type="number" {...form.register("year")} />
            </FormRow>
            {period === "MONTHLY" && (
              <FormRow label="Mes" htmlFor="b-month" error={errors.month?.message}>
                <Controller control={form.control} name="month" render={({ field }) => (
                  <SelectField id="b-month" value={String(field.value)} onChange={(v) => field.onChange(Number(v))} options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} />
                )} />
              </FormRow>
            )}
            <FormRow label="Límite general" htmlFor="b-total" optional error={errors.totalLimit?.message} hint="Vacío = suma de las categorías." className="sm:col-span-2">
              <Input id="b-total" inputMode="decimal" className="tabular" {...form.register("totalLimit")} />
            </FormRow>
            <FormRow label="Alertar al (%)" htmlFor="b-thr" error={errors.alertThreshold?.message}>
              <Input id="b-thr" type="number" min={1} max={100} {...form.register("alertThreshold")} />
            </FormRow>
          </div>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[13px] font-medium">Límites por categoría</legend>
            {items.fields.map((field, index) => (
              <div key={field.id} className="grid grid-cols-[1fr_130px_auto] items-start gap-2">
                <Controller control={form.control} name={`items.${index}.categoryId`} render={({ field: f }) => (
                  <SelectField
                    id={`b-cat-${index}`}
                    aria-label="Categoría"
                    value={f.value || null}
                    onChange={(v) => f.onChange(v)}
                    options={categories.map((c) => ({ value: c.id, label: c.name, color: c.color, disabled: used.has(c.id) && c.id !== f.value }))}
                    invalid={!!errors.items?.[index]?.categoryId}
                  />
                )} />
                <div>
                  <Input aria-label="Límite" inputMode="decimal" className="text-right tabular" aria-invalid={!!errors.items?.[index]?.limit} {...form.register(`items.${index}.limit`)} />
                  {errors.items?.[index]?.limit && <p className="mt-1 text-xs text-negative">{errors.items[index]?.limit?.message}</p>}
                </div>
                <Button type="button" variant="ghost" size="icon" aria-label="Quitar categoría" onClick={() => items.remove(index)}><Trash2 /></Button>
              </div>
            ))}
            {errors.items?.message && <p className="text-xs text-negative">{errors.items.message}</p>}
            {errors.items?.root?.message && <p className="text-xs text-negative">{errors.items.root.message}</p>}
            <div className="flex items-center justify-between">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={used.size >= categories.length}
                onClick={() => items.append({ categoryId: categories.find((c) => !used.has(c.id))?.id ?? "", limit: "" })}
              >
                <Plus /> Agregar categoría
              </Button>
              <span className="text-xs text-muted-foreground tabular">Suma de categorías: {formatMoney(itemsTotal)}</span>
            </div>
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{isPending && <Loader2 className="animate-spin" />} Guardar presupuesto</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
