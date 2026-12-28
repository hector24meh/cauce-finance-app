"use client";

import { useState, type ReactNode } from "react";
import { Controller } from "react-hook-form";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { ACCOUNT_COLORS } from "@/components/accounts/account-form-dialog";
import { GOAL_KIND_LABEL, PRIORITY_LABEL } from "@/config/labels";
import { addContributionAction, deleteGoalAction, saveGoalAction } from "@/features/goals/actions";
import { useActionForm } from "@/hooks/use-action-form";
import { contributionSchema, GOAL_KINDS, goalSchema, type ContributionInput, type GoalInput } from "@/schemas/goal";

export interface AccountOption {
  id: string;
  name: string;
  color: string;
}

export function GoalFormDialog({ goalId, initial, accounts, trigger, title }: { goalId?: string; initial: GoalInput; accounts: AccountOption[]; trigger: ReactNode; title: string }) {
  const [open, setOpen] = useState(false);
  const { form, submit, isPending, errors } = useActionForm<GoalInput>({
    schema: goalSchema as never,
    defaultValues: initial,
    action: (v) => saveGoalAction(goalId ?? null, v),
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) form.reset(initial); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Asocia una cuenta para que las aportaciones muevan dinero real hacia ella.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Nombre" htmlFor="g-name" error={errors.name?.message} className="sm:col-span-2">
            <Input id="g-name" {...form.register("name")} />
          </FormRow>
          <FormRow label="Tipo de meta" htmlFor="g-kind">
            <Controller control={form.control} name="kind" render={({ field }) => (
              <SelectField id="g-kind" value={field.value} onChange={(v) => field.onChange(v)} options={GOAL_KINDS.map((k) => ({ value: k, label: GOAL_KIND_LABEL[k] }))} />
            )} />
          </FormRow>
          <FormRow label="Prioridad" htmlFor="g-prio">
            <Controller control={form.control} name="priority" render={({ field }) => (
              <SelectField id="g-prio" value={field.value} onChange={(v) => field.onChange(v)} options={(["HIGH", "MEDIUM", "LOW"] as const).map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
            )} />
          </FormRow>
          <FormRow label="Monto objetivo" htmlFor="g-target" error={errors.targetAmount?.message}>
            <Input id="g-target" inputMode="decimal" className="tabular" {...form.register("targetAmount")} />
          </FormRow>
          <FormRow label="Aportación mensual planeada" htmlFor="g-monthly" error={errors.monthlyContribution?.message}>
            <Input id="g-monthly" inputMode="decimal" className="tabular" {...form.register("monthlyContribution")} />
          </FormRow>
          <FormRow label="Fecha de inicio" htmlFor="g-start" error={errors.startDate?.message}>
            <Input id="g-start" type="date" {...form.register("startDate")} />
          </FormRow>
          <FormRow label="Fecha objetivo" htmlFor="g-date" error={errors.targetDate?.message}>
            <Input id="g-date" type="date" {...form.register("targetDate")} />
          </FormRow>
          <FormRow label="Cuenta asociada" htmlFor="g-acc" optional className="sm:col-span-2">
            <Controller control={form.control} name="accountId" render={({ field }) => (
              <SelectField id="g-acc" value={field.value} onChange={(v) => field.onChange(v)} noneLabel="Sin cuenta (sólo asignación)" options={accounts.map((a) => ({ value: a.id, label: a.name, color: a.color }))} />
            )} />
          </FormRow>
          <FormRow label="Color" htmlFor="g-color" className="sm:col-span-2">
            <Controller control={form.control} name="color" render={({ field }) => (
              <div id="g-color" role="radiogroup" aria-label="Color" className="flex gap-2">
                {ACCOUNT_COLORS.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={field.value === c} aria-label={c} onClick={() => field.onChange(c)} className="size-6 rounded-full ring-offset-2 ring-offset-background aria-checked:ring-2 aria-checked:ring-foreground" style={{ backgroundColor: c }} />
                ))}
              </div>
            )} />
          </FormRow>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{isPending && <Loader2 className="animate-spin" />} Guardar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ContributionDialog({
  goal,
  accounts,
  today,
  trigger,
}: {
  goal: { id: string; name: string; accountId: string | null; accountName: string | null; requiredMonthly: string };
  accounts: AccountOption[];
  today: string;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const initial: ContributionInput = {
    goalId: goal.id,
    date: today,
    amount: Number(goal.requiredMonthly) > 0 ? goal.requiredMonthly : "",
    mode: goal.accountId ? "transfer" : "manual",
    direction: "deposit",
    fromAccountId: accounts.find((a) => a.id !== goal.accountId)?.id ?? null,
    notes: null,
  };
  const { form, submit, isPending, errors } = useActionForm<ContributionInput>({
    schema: contributionSchema as never,
    defaultValues: initial,
    action: addContributionAction,
    onSuccess: () => setOpen(false),
  });
  const mode = form.watch("mode");
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) form.reset(initial); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Aportar a {goal.name}</DialogTitle>
          <DialogDescription>
            {mode === "transfer"
              ? `Se registra una transferencia hacia ${goal.accountName}; no cuenta como gasto.`
              : "Asigna dinero que ya está apartado, o registra un retiro de la meta. No mueve saldos."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <FormRow label="Tipo" htmlFor="c-mode">
            <Controller control={form.control} name="mode" render={({ field }) => (
              <SelectField
                id="c-mode"
                value={field.value}
                onChange={(v) => { field.onChange(v); if (v === "transfer") form.setValue("direction", "deposit"); }}
                options={[
                  { value: "transfer", label: "Transferir desde una cuenta", disabled: !goal.accountId },
                  { value: "manual", label: "Asignación o retiro manual" },
                ]}
              />
            )} />
          </FormRow>
          {mode === "transfer" ? (
            <FormRow label="Desde la cuenta" htmlFor="c-from" error={errors.fromAccountId?.message}>
              <Controller control={form.control} name="fromAccountId" render={({ field }) => (
                <SelectField id="c-from" value={field.value} onChange={(v) => field.onChange(v)} options={accounts.filter((a) => a.id !== goal.accountId).map((a) => ({ value: a.id, label: a.name, color: a.color }))} />
              )} />
            </FormRow>
          ) : (
            <FormRow label="Movimiento" htmlFor="c-dir">
              <Controller control={form.control} name="direction" render={({ field }) => (
                <SelectField id="c-dir" value={field.value} onChange={(v) => field.onChange(v)} options={[{ value: "deposit", label: "Aportación" }, { value: "withdrawal", label: "Retiro" }]} />
              )} />
            </FormRow>
          )}
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="Monto" htmlFor="c-amount" error={errors.amount?.message}>
              <Input id="c-amount" inputMode="decimal" className="tabular" {...form.register("amount")} />
            </FormRow>
            <FormRow label="Fecha" htmlFor="c-date" error={errors.date?.message}>
              <Input id="c-date" type="date" {...form.register("date")} />
            </FormRow>
          </div>
          <FormRow label="Notas" htmlFor="c-notes" optional>
            <Input id="c-notes" {...form.register("notes")} />
          </FormRow>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{isPending && <Loader2 className="animate-spin" />} Registrar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteGoalButton({ goalId, name, trigger }: { goalId: string; name: string; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={`¿Eliminar la meta "${name}"?`}
        description="Las aportaciones manuales se eliminan. Las transferencias realizadas se conservan como transferencias normales (el dinero sigue en la cuenta)."
        confirmLabel="Eliminar meta"
        onConfirm={async () => {
          const r = await deleteGoalAction(goalId);
          if (r.ok) toast.success(r.message);
          else toast.error(r.error);
          return r.ok;
        }}
      />
    </>
  );
}
