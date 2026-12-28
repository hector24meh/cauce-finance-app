"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Controller, type Resolver, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { ACCOUNT_TYPE_LABEL, PAYMENT_METHOD_LABEL, TRANSACTION_STATUS_LABEL, TRANSACTION_TYPE_LABEL } from "@/config/labels";
import { saveTransactionAction } from "@/features/transactions/actions";
import { categoryKindFor, requiresCategory, requiresDestination, type TxType } from "@/lib/finance/ledger";
import { formatDate, formatMoney } from "@/lib/format";
import { FORM_TRANSACTION_TYPES, PAYMENT_METHODS, TRANSACTION_STATUSES, transactionSchema, type TransactionInput } from "@/schemas/transaction";
import type { DuplicateMatch } from "@/services/transaction-service";
import type { AccountDTO, CategoryOptionDTO, GoalOptionDTO } from "@/types/dto";

export interface TransactionFormOptions {
  accounts: Pick<AccountDTO, "id" | "name" | "type" | "color" | "status">[];
  categories: CategoryOptionDTO[];
  goals: GoalOptionDTO[];
}

export type TransactionFormInitial = Partial<TransactionInput>;

const TYPE_HELP: Record<string, string> = {
  INCOME: "Dinero que entra a una cuenta (salario, honorarios, rendimientos).",
  EXPENSE: "Consumo. Si pagas con tarjeta de crédito, registra la compra aquí con la tarjeta como cuenta.",
  TRANSFER: "Movimiento entre tus cuentas. No es ingreso ni gasto.",
  CARD_PAYMENT: "Liquida el pasivo de una tarjeta. No es un gasto nuevo: el gasto ya se registró al comprar.",
  GOAL_CONTRIBUTION: "Aparta dinero hacia una meta de ahorro (transferencia a la cuenta de la meta).",
  ADJUSTMENT: "Corrige el saldo para cuadrar con tu banco. Usa signo negativo para disminuir.",
  REFUND: "Devolución de una compra: reduce el gasto de la categoría.",
};

export function TransactionFormDialog({
  open,
  onOpenChange,
  transactionId,
  initial,
  options,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  transactionId?: string | null;
  initial?: TransactionFormInitial;
  options: TransactionFormOptions;
  today: string;
}) {
  const [pending, start] = useTransition();
  const [duplicates, setDuplicates] = useState<DuplicateMatch[] | null>(null);
  const activeAccounts = options.accounts.filter((a) => a.status === "ACTIVE" || a.id === initial?.accountId || a.id === initial?.destinationAccountId);

  const defaults: TransactionInput = {
    date: today,
    description: "",
    amount: "",
    type: "EXPENSE",
    status: "CLEARED",
    accountId: activeAccounts.find((a) => a.type === "CHECKING")?.id ?? activeAccounts[0]?.id ?? "",
    destinationAccountId: null,
    categoryId: null,
    subcategoryId: null,
    paymentMethod: "DEBIT_CARD",
    notes: null,
    isExtraordinary: false,
    goalId: null,
    installmentMonths: null,
    force: false,
    ...initial,
  };

  const form = useForm<TransactionInput, unknown, TransactionInput>({
    resolver: zodResolver(transactionSchema as never) as unknown as Resolver<TransactionInput, unknown, TransactionInput>,
    defaultValues: defaults,
    mode: "onTouched",
  });
  // Reinicia con los valores del movimiento cada vez que se abre el diálogo.
  const initialKey = JSON.stringify(initial ?? null);
  useEffect(() => {
    if (open) form.reset(defaults);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, transactionId, initialKey]);
  const errors = form.formState.errors;
  const type = form.watch("type") as TxType;
  const accountId = form.watch("accountId");
  const categoryId = form.watch("categoryId");
  const goalId = form.watch("goalId");
  const origin = options.accounts.find((a) => a.id === accountId);
  const needsDestination = requiresDestination(type);
  const needsCategory = requiresCategory(type);
  const kind = categoryKindFor(type);

  const accountOptions = (filter?: (a: (typeof activeAccounts)[number]) => boolean) =>
    activeAccounts.filter(filter ?? (() => true)).map((a) => ({ value: a.id, label: a.name, color: a.color, group: ACCOUNT_TYPE_LABEL[a.type] }));
  const categoryOptions = useMemo(
    () => options.categories.filter((c) => c.kind === kind).map((c) => ({ value: c.id, label: c.name, color: c.color })),
    [options.categories, kind],
  );
  const subcategoryOptions = options.categories.find((c) => c.id === categoryId)?.subcategories.map((s) => ({ value: s.id, label: s.name })) ?? [];
  const destinationOptions =
    type === "CARD_PAYMENT"
      ? accountOptions((a) => a.type === "CREDIT_CARD" && a.id !== accountId)
      : type === "GOAL_CONTRIBUTION"
        ? accountOptions((a) => a.type !== "CREDIT_CARD" && a.id !== accountId)
        : accountOptions((a) => a.type !== "CREDIT_CARD" && a.id !== accountId);

  function submit(force: boolean) {
    return form.handleSubmit((values) => {
      start(async () => {
        const result = await saveTransactionAction(transactionId ?? null, { ...values, force });
        if (!result.ok) {
          for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
            form.setError(field as keyof TransactionInput, { type: "server", message: messages[0] });
          }
          toast.error(result.error);
          return;
        }
        if (!result.data.saved) {
          setDuplicates(result.data.duplicates);
          return;
        }
        toast.success(result.message);
        setDuplicates(null);
        onOpenChange(false);
      });
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) setDuplicates(null);
        onOpenChange(o);
      }}
    >
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{transactionId ? "Editar movimiento" : "Nuevo movimiento"}</DialogTitle>
          <DialogDescription>{TYPE_HELP[type]}</DialogDescription>
        </DialogHeader>

        {activeAccounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">Primero crea una cuenta en el módulo Cuentas.</p>
        ) : (
          <form onSubmit={submit(false)} noValidate className="grid gap-4">
            <FormRow label="Tipo de movimiento" htmlFor="tx-type">
              <Controller
                control={form.control}
                name="type"
                render={({ field }) => (
                  <SelectField
                    id="tx-type"
                    value={field.value}
                    onChange={(v) => {
                      field.onChange(v);
                      const next = v as TxType;
                      if (!requiresCategory(next)) form.setValue("categoryId", null);
                      else if (categoryKindFor(next) !== kind) form.setValue("categoryId", null);
                      form.setValue("subcategoryId", null);
                      if (!requiresDestination(next)) form.setValue("destinationAccountId", null);
                      if (next !== "GOAL_CONTRIBUTION") form.setValue("goalId", null);
                      if (next !== "EXPENSE") form.setValue("installmentMonths", null);
                      if (next === "CARD_PAYMENT" || next === "TRANSFER" || next === "GOAL_CONTRIBUTION") form.setValue("paymentMethod", "TRANSFER");
                    }}
                    options={FORM_TRANSACTION_TYPES.map((t) => ({ value: t, label: TRANSACTION_TYPE_LABEL[t] }))}
                  />
                )}
              />
            </FormRow>

            <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
              <FormRow label="Descripción" htmlFor="tx-desc" error={errors.description?.message}>
                <Input id="tx-desc" aria-invalid={!!errors.description} {...form.register("description")} placeholder="p. ej. Supermercado" />
              </FormRow>
              <FormRow
                label={type === "ADJUSTMENT" ? "Monto (±)" : "Monto"}
                htmlFor="tx-amount"
                error={errors.amount?.message}
              >
                <Input id="tx-amount" inputMode="decimal" className="text-right tabular" aria-invalid={!!errors.amount} {...form.register("amount")} placeholder="0.00" />
              </FormRow>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormRow label="Fecha" htmlFor="tx-date" error={errors.date?.message}>
                <Input id="tx-date" type="date" {...form.register("date")} />
              </FormRow>
              <FormRow label="Estado" htmlFor="tx-status">
                <Controller
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <SelectField id="tx-status" value={field.value} onChange={(v) => field.onChange(v)} options={TRANSACTION_STATUSES.map((s) => ({ value: s, label: TRANSACTION_STATUS_LABEL[s] }))} />
                  )}
                />
              </FormRow>
              <FormRow label={needsDestination ? "Cuenta de origen" : type === "INCOME" || type === "REFUND" ? "Cuenta que recibe" : "Cuenta"} htmlFor="tx-account" error={errors.accountId?.message}>
                <Controller
                  control={form.control}
                  name="accountId"
                  render={({ field }) => (
                    <SelectField
                      id="tx-account"
                      value={field.value}
                      onChange={(v) => {
                        field.onChange(v);
                        const acc = options.accounts.find((a) => a.id === v);
                        if (acc?.type === "CREDIT_CARD" && type === "EXPENSE") form.setValue("paymentMethod", "CREDIT_CARD");
                        if (acc?.type === "CASH") form.setValue("paymentMethod", "CASH");
                      }}
                      options={type === "CARD_PAYMENT" ? accountOptions((a) => a.type !== "CREDIT_CARD") : accountOptions()}
                    />
                  )}
                />
              </FormRow>
              {needsDestination ? (
                <FormRow label={type === "CARD_PAYMENT" ? "Tarjeta a pagar" : "Cuenta de destino"} htmlFor="tx-dest" error={errors.destinationAccountId?.message}>
                  <Controller
                    control={form.control}
                    name="destinationAccountId"
                    render={({ field }) => (
                      <SelectField id="tx-dest" value={field.value} onChange={(v) => field.onChange(v)} options={destinationOptions} placeholder="Selecciona destino" invalid={!!errors.destinationAccountId} />
                    )}
                  />
                </FormRow>
              ) : (
                <FormRow label="Método de pago" htmlFor="tx-method">
                  <Controller
                    control={form.control}
                    name="paymentMethod"
                    render={({ field }) => (
                      <SelectField id="tx-method" value={field.value} onChange={(v) => field.onChange(v)} options={PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABEL[m] }))} />
                    )}
                  />
                </FormRow>
              )}
            </div>

            {type === "GOAL_CONTRIBUTION" && (
              <FormRow label="Meta" htmlFor="tx-goal" error={errors.goalId?.message} hint={options.goals.length === 0 ? "Crea una meta en Metas de ahorro." : undefined}>
                <Controller
                  control={form.control}
                  name="goalId"
                  render={({ field }) => (
                    <SelectField
                      id="tx-goal"
                      value={field.value}
                      onChange={(v) => {
                        field.onChange(v);
                        const goal = options.goals.find((g) => g.id === v);
                        if (goal?.accountId) form.setValue("destinationAccountId", goal.accountId);
                      }}
                      options={options.goals.map((g) => ({ value: g.id, label: g.name }))}
                      placeholder="Selecciona la meta"
                    />
                  )}
                />
              </FormRow>
            )}
            {type === "GOAL_CONTRIBUTION" && goalId && options.goals.find((g) => g.id === goalId)?.accountId && (
              <p className="-mt-2 text-xs text-muted-foreground">El destino se fijó a la cuenta asociada a la meta.</p>
            )}

            {needsCategory && (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormRow label="Categoría" htmlFor="tx-cat" error={errors.categoryId?.message}>
                  <Controller
                    control={form.control}
                    name="categoryId"
                    render={({ field }) => (
                      <SelectField
                        id="tx-cat"
                        value={field.value}
                        onChange={(v) => {
                          field.onChange(v);
                          form.setValue("subcategoryId", null);
                        }}
                        options={categoryOptions}
                        placeholder="Selecciona"
                        invalid={!!errors.categoryId}
                      />
                    )}
                  />
                </FormRow>
                <FormRow label="Subcategoría" htmlFor="tx-sub" optional>
                  <Controller
                    control={form.control}
                    name="subcategoryId"
                    render={({ field }) => (
                      <SelectField id="tx-sub" value={field.value} onChange={(v) => field.onChange(v)} options={subcategoryOptions} noneLabel="Sin subcategoría" disabled={!categoryId} />
                    )}
                  />
                </FormRow>
              </div>
            )}

            {type === "EXPENSE" && origin?.type === "CREDIT_CARD" && (
              <FormRow label="Meses sin intereses" htmlFor="tx-msi" optional error={errors.installmentMonths?.message} hint="El gasto se reconoce completo hoy; las mensualidades se programan en la tarjeta.">
                <Controller
                  control={form.control}
                  name="installmentMonths"
                  render={({ field }) => (
                    <SelectField
                      id="tx-msi"
                      value={field.value ? String(field.value) : null}
                      onChange={(v) => field.onChange(v ? Number(v) : null)}
                      noneLabel="De contado"
                      options={[3, 6, 9, 12, 18, 24].map((m) => ({ value: String(m), label: `${m} MSI` }))}
                    />
                  )}
                />
              </FormRow>
            )}

            {type === "INCOME" && (
              <label className="flex items-start gap-2.5 text-sm">
                <Controller
                  control={form.control}
                  name="isExtraordinary"
                  render={({ field }) => <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" />}
                />
                <span>
                  Ingreso extraordinario
                  <span className="block text-xs text-muted-foreground">Aguinaldo, bonos o ventas únicas: se excluye de la estabilidad de ingresos y de la línea base de proyecciones.</span>
                </span>
              </label>
            )}

            <FormRow label="Notas" htmlFor="tx-notes" optional>
              <Textarea id="tx-notes" rows={2} {...form.register("notes")} />
            </FormRow>

            {duplicates && duplicates.length > 0 && (
              <div role="alert" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                <p className="flex items-center gap-2 font-medium"><AlertTriangle className="size-4 text-warning" /> Posible duplicado</p>
                <p className="mt-1 text-muted-foreground">Ya existe un movimiento similar en esta cuenta:</p>
                <ul className="mt-2 space-y-1">
                  {duplicates.map((d) => (
                    <li key={d.id} className="flex justify-between gap-3 tabular">
                      <span className="truncate">{formatDate(d.date)} · {d.description}</span>
                      <span>{formatMoney(d.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
              {duplicates?.length ? (
                <Button type="button" disabled={pending} onClick={() => submit(true)()}>
                  {pending && <Loader2 className="animate-spin" />} Guardar de todos modos
                </Button>
              ) : (
                <Button type="submit" disabled={pending}>
                  {pending && <Loader2 className="animate-spin" />}
                  {transactionId ? "Guardar cambios" : "Registrar"}
                </Button>
              )}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
