"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Controller } from "react-hook-form";
import { Loader2, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import type { TransactionFormOptions } from "@/components/transactions/transaction-form-dialog";
import { ACCOUNT_TYPE_LABEL, FREQUENCY_LABEL, PAYMENT_METHOD_LABEL, TRANSACTION_TYPE_LABEL } from "@/config/labels";
import { deleteRecurringAction, generateDueAction, saveRecurringAction } from "@/features/recurring/actions";
import { useActionForm } from "@/hooks/use-action-form";
import { FREQUENCIES, RECURRING_TYPES, recurringSchema, type RecurringInput } from "@/schemas/recurring";
import { PAYMENT_METHODS } from "@/schemas/transaction";

export function RecurringFormDialog({ ruleId, initial, options, trigger, title }: { ruleId?: string; initial: RecurringInput; options: TransactionFormOptions; trigger: ReactNode; title: string }) {
  const [open, setOpen] = useState(false);
  const { form, submit, isPending, errors } = useActionForm<RecurringInput>({
    schema: recurringSchema as never,
    defaultValues: initial,
    action: (v) => saveRecurringAction(ruleId ?? null, v),
    onSuccess: () => setOpen(false),
  });
  const type = form.watch("type");
  const categoryId = form.watch("categoryId");
  const frequency = form.watch("frequency");
  const monthDays = form.watch("monthDays") ?? [];
  const setDay = (i: number, raw: string) => {
    const next = [...monthDays];
    const n = Number(raw.replace(/\D/g, ""));
    next[i] = n;
    const clean = next.filter((d) => d >= 1 && d <= 31);
    form.setValue("monthDays", clean.length === 2 ? clean : next.filter((d) => d > 0), { shouldValidate: clean.length === 2 });
  };
  const isTransfer = type === "TRANSFER" || type === "CARD_PAYMENT";
  const accounts = options.accounts.filter((a) => a.status === "ACTIVE");
  const acc = (f?: (a: (typeof accounts)[number]) => boolean) => accounts.filter(f ?? (() => true)).map((a) => ({ value: a.id, label: a.name, color: a.color, group: ACCOUNT_TYPE_LABEL[a.type] }));
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) form.reset(initial); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Con generación automática, cada ocurrencia se registra como pendiente en su fecha para que la confirmes.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Tipo" htmlFor="r-type">
            <Controller control={form.control} name="type" render={({ field }) => (
              <SelectField id="r-type" value={field.value} onChange={(v) => { field.onChange(v); form.setValue("categoryId", null); form.setValue("subcategoryId", null); form.setValue("destinationAccountId", null); }} options={RECURRING_TYPES.map((t) => ({ value: t, label: TRANSACTION_TYPE_LABEL[t] }))} />
            )} />
          </FormRow>
          <FormRow label="Frecuencia" htmlFor="r-freq">
            <Controller control={form.control} name="frequency" render={({ field }) => (
              <SelectField id="r-freq" value={field.value} onChange={(v) => field.onChange(v)} options={FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }))} />
            )} />
          </FormRow>
          <FormRow label="Descripción" htmlFor="r-desc" error={errors.description?.message} className="sm:col-span-2">
            <Input id="r-desc" {...form.register("description")} />
          </FormRow>
          <FormRow label="Monto" htmlFor="r-amount" error={errors.amount?.message}>
            <Input id="r-amount" inputMode="decimal" className="tabular" {...form.register("amount")} />
          </FormRow>
          <FormRow label={isTransfer ? "Cuenta de origen" : "Cuenta"} htmlFor="r-acc">
            <Controller control={form.control} name="accountId" render={({ field }) => (
              <SelectField id="r-acc" value={field.value} onChange={(v) => field.onChange(v)} options={type === "CARD_PAYMENT" ? acc((a) => a.type !== "CREDIT_CARD") : acc()} />
            )} />
          </FormRow>
          {isTransfer ? (
            <FormRow label={type === "CARD_PAYMENT" ? "Tarjeta" : "Cuenta destino"} htmlFor="r-dest" className="sm:col-span-2">
              <Controller control={form.control} name="destinationAccountId" render={({ field }) => (
                <SelectField id="r-dest" value={field.value} onChange={(v) => field.onChange(v)} options={acc((a) => (type === "CARD_PAYMENT" ? a.type === "CREDIT_CARD" : a.type !== "CREDIT_CARD"))} />
              )} />
            </FormRow>
          ) : (
            <>
              <FormRow label="Categoría" htmlFor="r-cat">
                <Controller control={form.control} name="categoryId" render={({ field }) => (
                  <SelectField id="r-cat" value={field.value} onChange={(v) => { field.onChange(v); form.setValue("subcategoryId", null); }} options={options.categories.filter((c) => c.kind === type).map((c) => ({ value: c.id, label: c.name, color: c.color }))} />
                )} />
              </FormRow>
              <FormRow label="Subcategoría" htmlFor="r-sub" optional>
                <Controller control={form.control} name="subcategoryId" render={({ field }) => (
                  <SelectField id="r-sub" value={field.value} onChange={(v) => field.onChange(v)} noneLabel="Sin subcategoría" disabled={!categoryId} options={options.categories.find((c) => c.id === categoryId)?.subcategories.map((s) => ({ value: s.id, label: s.name })) ?? []} />
                )} />
              </FormRow>
            </>
          )}
          <FormRow label="Método de pago" htmlFor="r-method">
            <Controller control={form.control} name="paymentMethod" render={({ field }) => (
              <SelectField id="r-method" value={field.value} onChange={(v) => field.onChange(v)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABEL[m] }))} />
            )} />
          </FormRow>
          <div />
          <FormRow label="Inicio" htmlFor="r-start" error={errors.startDate?.message}>
            <Input id="r-start" type="date" {...form.register("startDate")} />
          </FormRow>
          <FormRow label="Fin" htmlFor="r-end" optional error={errors.endDate?.message}>
            <Input id="r-end" type="date" {...form.register("endDate")} />
          </FormRow>
          {frequency === "SEMIMONTHLY" && (
            <FormRow label="Días de pago" htmlFor="r-days" hint="Por omisión el 15 y el último día del mes. Escribe 31 para «último día»." error={(errors.monthDays as { message?: string } | undefined)?.message} className="sm:col-span-2">
              <div className="flex items-center gap-2">
                <Input id="r-days" aria-label="Primer día" inputMode="numeric" className="w-20 tabular" placeholder="15" value={monthDays[0] ?? ""} onChange={(e) => setDay(0, e.target.value)} />
                <span className="text-sm text-muted-foreground">y</span>
                <Input aria-label="Segundo día" inputMode="numeric" className="w-20 tabular" placeholder="31" value={monthDays[1] ?? ""} onChange={(e) => setDay(1, e.target.value)} />
              </div>
            </FormRow>
          )}
          <FormRow label="Descripción (opcional)" htmlFor="r-notes" optional className="sm:col-span-2">
            <Input id="r-notes" placeholder="p. ej. Pago mensual del financiamiento de mi automóvil" {...form.register("notes")} />
          </FormRow>
          {type === "INCOME" ? (
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <Controller control={form.control} name="isVariable" render={({ field }) => <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" />} />
              <span>Monto variable<span className="block text-xs text-muted-foreground">Comisiones u honorarios: el monto es un estimado.</span></span>
            </label>
          ) : (
            <FormRow label="Recordatorio" htmlFor="r-remind" className="sm:col-span-2">
              <Controller control={form.control} name="reminderDaysBefore" render={({ field }) => (
                <SelectField id="r-remind" value={field.value == null ? null : String(field.value)} onChange={(v) => field.onChange(v == null ? null : Number(v))} noneLabel="Según mis preferencias de avisos" options={[["0", "Sin recordatorio"], ["1", "1 día antes"], ["3", "3 días antes"], ["5", "5 días antes"], ["7", "Una semana antes"]].map(([value, label]) => ({ value, label }))} />
              )} />
            </FormRow>
          )}
          <label className="flex items-center gap-2 text-sm">
            <Controller control={form.control} name="autoCreate" render={({ field }) => <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} />} />
            Generar automáticamente
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Controller control={form.control} name="isActive" render={({ field }) => <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} />} />
            Regla activa
          </label>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{isPending && <Loader2 className="animate-spin" />} Guardar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RecurringRowActions({ ruleId, name, initial, options }: { ruleId: string; name: string; initial: RecurringInput; options: TransactionFormOptions }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex justify-end gap-1">
      <RecurringFormDialog title="Editar regla" ruleId={ruleId} initial={initial} options={options} trigger={<Button variant="ghost" size="icon-sm" aria-label={`Editar ${name}`}><Pencil /></Button>} />
      <Button variant="ghost" size="icon-sm" aria-label={`Eliminar ${name}`} onClick={() => setConfirm(true)}><Trash2 /></Button>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={`¿Eliminar "${name}"?`} description="Los movimientos ya generados se conservan." confirmLabel="Eliminar" onConfirm={async () => { const r = await deleteRecurringAction(ruleId); if (r.ok) toast.success(r.message); else toast.error(r.error); return r.ok; }} />
    </div>
  );
}

export function GenerateDueButton() {
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" disabled={pending} onClick={() => start(async () => { const r = await generateDueAction(); if (r.ok) toast.success(r.message); else toast.error(r.error); })}>
      {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Generar vencidos
    </Button>
  );
}
