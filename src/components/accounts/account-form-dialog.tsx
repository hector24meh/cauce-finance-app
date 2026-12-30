"use client";

import { useState, type ReactNode } from "react";
import { Controller } from "react-hook-form";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { ACCOUNT_TYPE_LABEL } from "@/config/labels";
import { createAccountAction, updateAccountAction } from "@/features/accounts/actions";
import { useActionForm } from "@/hooks/use-action-form";
import { ACCOUNT_TYPES, accountSchema, type AccountFormValues, type AccountInput } from "@/schemas/account";
import type { AccountDTO } from "@/types/dto";

export const ACCOUNT_COLORS = ["#1F6F5C", "#1F74B0", "#6A5ACD", "#C47F3B", "#B5504B", "#4F8A3C", "#55707F", "#8A8F98"];

function defaults(account: AccountDTO | undefined, today: string): AccountFormValues {
  if (!account) {
    return { name: "", institution: "", type: "CHECKING", initialBalance: "0", openedOn: today, color: ACCOUNT_COLORS[0], debitLastFour: "", creditCard: null };
  }
  const isCard = account.type === "CREDIT_CARD";
  return {
    name: account.name,
    institution: account.institution ?? "",
    type: account.type,
    initialBalance: isCard ? account.initialBalance.replace(/^-/, "") : account.initialBalance,
    openedOn: account.openedOn,
    color: account.color,
    debitLastFour: account.debitLastFour ?? "",
    creditCard: account.creditCard
      ? {
          creditLimit: account.creditCard.creditLimit,
          statementDay: account.creditCard.statementDay,
          paymentDueDays: account.creditCard.paymentDueDays,
          annualInterestRate: account.creditCard.annualInterestRate,
          lastFour: account.creditCard.lastFour ?? "",
        }
      : null,
  };
}

export function AccountFormDialog({ account, today, trigger, onSaved }: { account?: AccountDTO; today: string; trigger: ReactNode; onSaved?: () => void }) {
  const [open, setOpen] = useState(false);
  const { form, submit, isPending, errors } = useActionForm<AccountInput, unknown>({
    schema: accountSchema as never,
    defaultValues: defaults(account, today) as AccountInput,
    action: (values) => (account ? updateAccountAction(account.id, values) : createAccountAction(values)),
    onSuccess: () => {
      setOpen(false);
      onSaved?.();
      if (!account) form.reset(defaults(undefined, today) as AccountInput);
    },
  });
  const type = form.watch("type");
  const isCard = type === "CREDIT_CARD";

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) form.reset(defaults(account, today) as AccountInput);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{account ? "Editar cuenta" : "Nueva cuenta"}</DialogTitle>
          <DialogDescription>El saldo actual se calcula a partir del saldo inicial y los movimientos registrados.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Nombre" htmlFor="acc-name" error={errors.name?.message} className="sm:col-span-2">
              <Input id="acc-name" aria-invalid={!!errors.name} {...form.register("name")} placeholder="p. ej. Nómina BBVA" />
            </FormRow>
            <FormRow label="Tipo" htmlFor="acc-type" error={errors.type?.message}>
              <Controller
                control={form.control}
                name="type"
                render={({ field }) => (
                  <SelectField
                    id="acc-type"
                    value={field.value}
                    onChange={(v) => {
                      field.onChange(v);
                      if (v === "CREDIT_CARD" && !form.getValues("creditCard")) {
                        form.setValue("creditCard", { creditLimit: "", statementDay: 1, paymentDueDays: 20, annualInterestRate: "", lastFour: "" } as never);
                      }
                      if (v !== "CREDIT_CARD") form.setValue("creditCard", null);
                    }}
                    options={ACCOUNT_TYPES.map((t) => ({ value: t, label: ACCOUNT_TYPE_LABEL[t] }))}
                  />
                )}
              />
            </FormRow>
            <FormRow label="Institución" htmlFor="acc-inst" optional error={errors.institution?.message}>
              <Input id="acc-inst" {...form.register("institution")} placeholder="Banco o emisor" />
            </FormRow>
            <FormRow
              label={isCard ? "Saldo adeudado al registrar" : "Saldo inicial"}
              htmlFor="acc-initial"
              error={errors.initialBalance?.message}
              hint={isCard ? "Lo que debías en la tarjeta en la fecha de apertura." : "Puede ser negativo (sobregiro)."}
            >
              <Input id="acc-initial" inputMode="decimal" className="tabular" aria-invalid={!!errors.initialBalance} {...form.register("initialBalance")} />
            </FormRow>
            <FormRow label="Fecha del saldo" htmlFor="acc-date" error={errors.openedOn?.message} hint="Saldo al inicio de ese día. Los movimientos anteriores se consideran ya incluidos.">
              <Input id="acc-date" type="date" {...form.register("openedOn")} />
            </FormRow>
          </div>

          {!isCard && (type === "CHECKING" || type === "DIGITAL" || type === "SAVINGS") && (
            <FormRow label="Últimos 4 dígitos de la tarjeta de débito" htmlFor="acc-debit4" optional error={errors.debitLastFour?.message} hint="Sirve para asociar automáticamente las notificaciones bancarias por correo.">
              <Input id="acc-debit4" inputMode="numeric" maxLength={4} autoComplete="off" {...form.register("debitLastFour")} />
            </FormRow>
          )}

          {isCard && (
            <fieldset className="grid gap-4 rounded-md border bg-subtle p-4 sm:grid-cols-2">
              <legend className="px-1 text-xs font-medium text-muted-foreground">Datos de la tarjeta</legend>
              <FormRow label="Límite de crédito" htmlFor="cc-limit" error={errors.creditCard?.creditLimit?.message}>
                <Input id="cc-limit" inputMode="decimal" className="tabular" {...form.register("creditCard.creditLimit")} />
              </FormRow>
              <FormRow label="Tasa de interés anual (%)" htmlFor="cc-rate" error={errors.creditCard?.annualInterestRate?.message}>
                <Input id="cc-rate" inputMode="decimal" className="tabular" {...form.register("creditCard.annualInterestRate")} />
              </FormRow>
              <FormRow label="Día de corte" htmlFor="cc-cut" error={errors.creditCard?.statementDay?.message}>
                <Input id="cc-cut" type="number" min={1} max={31} {...form.register("creditCard.statementDay")} />
              </FormRow>
              <FormRow label="Días para pagar tras el corte" htmlFor="cc-due" error={errors.creditCard?.paymentDueDays?.message}>
                <Input id="cc-due" type="number" min={1} max={60} {...form.register("creditCard.paymentDueDays")} />
              </FormRow>
              <FormRow label="Últimos 4 dígitos" htmlFor="cc-last4" optional error={errors.creditCard?.lastFour?.message} hint="Nunca guardamos el número completo ni el CVV.">
                <Input id="cc-last4" inputMode="numeric" maxLength={4} autoComplete="off" {...form.register("creditCard.lastFour")} />
              </FormRow>
              {errors.creditCard?.message && <p className="text-xs text-negative sm:col-span-2">{errors.creditCard.message}</p>}
            </fieldset>
          )}

          <FormRow label="Color identificador" htmlFor="acc-color">
            <Controller
              control={form.control}
              name="color"
              render={({ field }) => (
                <div id="acc-color" role="radiogroup" aria-label="Color" className="flex flex-wrap gap-2">
                  {ACCOUNT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={field.value === c}
                      aria-label={c}
                      onClick={() => field.onChange(c)}
                      className="size-6 rounded-full ring-offset-2 ring-offset-background transition aria-checked:ring-2 aria-checked:ring-foreground"
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              )}
            />
          </FormRow>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>
              {isPending && <Loader2 className="animate-spin" />}
              {account ? "Guardar cambios" : "Crear cuenta"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
