"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Controller, type Resolver, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, ChevronDown, Loader2 } from "lucide-react";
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
import { addDays, parseISODate, toISODate } from "@/lib/dates";
import { categoryKindFor, requiresCategory, requiresDestination, type TxType } from "@/lib/finance/ledger";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { FORM_TRANSACTION_TYPES, PAYMENT_METHODS, TRANSACTION_STATUSES, transactionSchema, type TransactionInput } from "@/schemas/transaction";
import type { DuplicateMatch } from "@/services/transaction-service";
import type { AccountDTO, CategoryOptionDTO, GoalOptionDTO } from "@/types/dto";

/** Movimiento frecuente: se reutiliza para autocompletar descripción, cuenta, categoría y monto. */
export interface TransactionTemplate {
  description: string;
  type: "EXPENSE" | "INCOME";
  categoryId: string | null;
  subcategoryId: string | null;
  accountId: string;
  paymentMethod: TransactionInput["paymentMethod"];
  amount: string;
  uses: number;
}

export interface TransactionFormOptions {
  accounts: Pick<AccountDTO, "id" | "name" | "type" | "color" | "status">[];
  categories: CategoryOptionDTO[];
  goals: GoalOptionDTO[];
  templates?: TransactionTemplate[];
}

export type TransactionFormInitial = Partial<TransactionInput>;

const TYPE_HELP: Record<string, string> = {
  INCOME: "Dinero que entra a una cuenta (salario, honorarios, rendimientos).",
  EXPENSE: "Consumo. Si pagas con tarjeta de crédito, elige la tarjeta como cuenta.",
  TRANSFER: "Movimiento entre tus cuentas. No es ingreso ni gasto.",
  CARD_PAYMENT: "Liquida el pasivo de una tarjeta. No es un gasto nuevo: el gasto ya se registró al comprar.",
  GOAL_CONTRIBUTION: "Aparta dinero hacia una meta de ahorro (transferencia a la cuenta de la meta).",
  ADJUSTMENT: "Corrige el saldo para cuadrar con tu banco. Usa signo negativo para disminuir.",
  REFUND: "Devolución de una compra: reduce el gasto de la categoría.",
};

/** Tipos más usados como botones; el resto en "Otro tipo". */
const PRIMARY_TYPES = ["EXPENSE", "INCOME", "TRANSFER", "CARD_PAYMENT"] as const;
const PRIMARY_LABEL: Record<(typeof PRIMARY_TYPES)[number], string> = { EXPENSE: "Gasto", INCOME: "Ingreso", TRANSFER: "Transferencia", CARD_PAYMENT: "Pago de tarjeta" };
const isPrimary = (t: string) => (PRIMARY_TYPES as readonly string[]).includes(t);
const LAST_ACCOUNT_KEY = (type: string) => `cauce.lastAccount.${type}`;
const shiftISO = (iso: string, days: number) => toISODate(addDays(parseISODate(iso), days));

function readLastAccount(type: string): string | null {
  try {
    return window.localStorage.getItem(LAST_ACCOUNT_KEY(type));
  } catch {
    return null;
  }
}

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
  const [showMore, setShowMore] = useState(false);
  // Si el usuario ya eligió categoría, el autocompletado no la sobrescribe.
  const [categoryTouched, setCategoryTouched] = useState(false);
  const activeAccounts = options.accounts.filter((a) => a.status === "ACTIVE" || a.id === initial?.accountId || a.id === initial?.destinationAccountId);
  const activeIds = useMemo(() => new Set(activeAccounts.map((a) => a.id)), [activeAccounts]);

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
    // Valida al enviar y luego en cada cambio: con el monto enfocado al abrir, validar al salir del campo
    // mostraba errores antes de tiempo y movía el diálogo bajo el cursor.
    mode: "onSubmit",
    reValidateMode: "onChange",
  });
  // Reinicia con los valores del movimiento cada vez que se abre el diálogo.
  const initialKey = JSON.stringify(initial ?? null);
  useEffect(() => {
    if (!open) return;
    const values = { ...defaults };
    // Nuevo movimiento: usa la última cuenta con la que se registró ese tipo.
    if (!transactionId && !initial?.accountId) {
      const last = readLastAccount(values.type);
      if (last && activeIds.has(last)) values.accountId = last;
      const acc = activeAccounts.find((a) => a.id === values.accountId);
      if (acc?.type === "CREDIT_CARD" && values.type === "EXPENSE") values.paymentMethod = "CREDIT_CARD";
      if (acc?.type === "CASH") values.paymentMethod = "CASH";
    }
    form.reset(values);
    setShowMore(!!transactionId && !!(initial?.notes || initial?.status === "PENDING"));
    setCategoryTouched(!!transactionId || !!initial?.categoryId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, transactionId, initialKey]);
  const errors = form.formState.errors;
  const type = form.watch("type") as TxType;
  const accountId = form.watch("accountId");
  const categoryId = form.watch("categoryId");
  const goalId = form.watch("goalId");
  const date = form.watch("date");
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
      : accountOptions((a) => a.type !== "CREDIT_CARD" && a.id !== accountId);
  const templates = useMemo(() => (options.templates ?? []).filter((t) => t.type === type), [options.templates, type]);

  function applyTemplate(t: TransactionTemplate, withAmount: boolean) {
    form.setValue("description", t.description, { shouldValidate: true });
    if (withAmount || !form.getValues("amount")) form.setValue("amount", t.amount, { shouldValidate: true });
    if (activeIds.has(t.accountId)) form.setValue("accountId", t.accountId, { shouldValidate: true });
    form.setValue("categoryId", t.categoryId, { shouldValidate: true });
    form.setValue("subcategoryId", t.subcategoryId);
    form.setValue("paymentMethod", t.paymentMethod);
    setCategoryTouched(true);
  }

  function changeType(next: TxType) {
    form.setValue("type", next);
    if (!requiresCategory(next) || categoryKindFor(next) !== kind) form.setValue("categoryId", null);
    form.setValue("subcategoryId", null);
    if (!requiresDestination(next)) form.setValue("destinationAccountId", null);
    if (next !== "GOAL_CONTRIBUTION") form.setValue("goalId", null);
    if (next !== "EXPENSE") form.setValue("installmentMonths", null);
    if (next === "CARD_PAYMENT" || next === "TRANSFER" || next === "GOAL_CONTRIBUTION") form.setValue("paymentMethod", "TRANSFER");
    setCategoryTouched(false);
    if (!transactionId) {
      const last = readLastAccount(next);
      if (last && activeIds.has(last)) form.setValue("accountId", last);
    }
  }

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
        try {
          window.localStorage.setItem(LAST_ACCOUNT_KEY(values.type), values.accountId);
        } catch {
          /* almacenamiento no disponible: sólo se pierde la preferencia */
        }
        setDuplicates(null);
        onOpenChange(false);
      });
    });
  }

  const categoryField = needsCategory && (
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
              setCategoryTouched(true);
            }}
            options={categoryOptions}
            placeholder="Selecciona"
            invalid={!!errors.categoryId}
          />
        )}
      />
    </FormRow>
  );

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
            <div className="flex flex-wrap items-center gap-1.5">
              <div role="radiogroup" aria-label="Tipo de movimiento" className="flex flex-wrap gap-1.5">
                {PRIMARY_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={type === t}
                    onClick={() => changeType(t)}
                    className={cn(
                      "h-8 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                      type === t ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:bg-secondary hover:text-foreground",
                    )}
                  >
                    {PRIMARY_LABEL[t]}
                  </button>
                ))}
              </div>
              <div className="w-40">
                <SelectField
                  id="tx-type"
                  aria-label="Otro tipo de movimiento"
                  value={isPrimary(type) ? null : type}
                  onChange={(v) => v && changeType(v as TxType)}
                  placeholder="Otro tipo…"
                  className={cn("h-8", !isPrimary(type) && "border-primary")}
                  options={FORM_TRANSACTION_TYPES.filter((t) => !isPrimary(t)).map((t) => ({ value: t, label: TRANSACTION_TYPE_LABEL[t] }))}
                />
              </div>
            </div>

            {!transactionId && templates.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs text-muted-foreground">Frecuentes · un toque llena todo</p>
                <div className="flex flex-wrap gap-1.5">
                  {templates.slice(0, 6).map((t) => (
                    <button
                      key={t.description}
                      type="button"
                      onClick={() => applyTemplate(t, true)}
                      className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border bg-card px-2.5 text-xs hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <span className="max-w-40 truncate">{t.description}</span>
                      <span className="text-muted-foreground tabular">{formatMoney(t.amount)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
              <FormRow label={type === "ADJUSTMENT" ? "Monto (±)" : "Monto"} htmlFor="tx-amount" error={errors.amount?.message}>
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground" aria-hidden>$</span>
                  <Input
                    id="tx-amount"
                    inputMode="decimal"
                    autoComplete="off"
                    autoFocus={!transactionId}
                    className="h-11 pl-7 text-right font-heading text-lg font-semibold tabular"
                    aria-invalid={!!errors.amount}
                    {...form.register("amount")}
                    placeholder="0.00"
                  />
                </div>
              </FormRow>
              <FormRow label="Descripción" htmlFor="tx-desc" error={errors.description?.message}>
                <Input
                  id="tx-desc"
                  list={templates.length ? "tx-templates" : undefined}
                  autoComplete="off"
                  className="h-11"
                  aria-invalid={!!errors.description}
                  {...form.register("description", {
                    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                      // Al elegir una sugerencia, reutiliza cuenta y categoría de la última vez.
                      const value = e.target.value.trim().toLowerCase();
                      const match = templates.find((t) => t.description.toLowerCase() === value);
                      if (match && !categoryTouched) applyTemplate(match, false);
                    },
                  })}
                  placeholder={type === "INCOME" ? "p. ej. Nómina" : "p. ej. Supermercado"}
                />
                {templates.length > 0 && (
                  <datalist id="tx-templates">
                    {templates.map((t) => (
                      <option key={t.description} value={t.description} />
                    ))}
                  </datalist>
                )}
              </FormRow>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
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
                        else if (acc?.type === "CASH") form.setValue("paymentMethod", "CASH");
                        else if (type === "EXPENSE" && form.getValues("paymentMethod") === "CREDIT_CARD") form.setValue("paymentMethod", "DEBIT_CARD");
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
                categoryField
              )}
              {needsDestination && categoryField}
            </div>

            <FormRow label="Fecha" htmlFor="tx-date" error={errors.date?.message}>
              <div className="flex gap-1.5">
                <Input id="tx-date" type="date" className="max-w-44 min-w-0 flex-1" {...form.register("date")} />
                {([["Hoy", 0], ["Ayer", -1]] as const).map(([label, offset]) => {
                  const value = shiftISO(today, offset);
                  return (
                    <Button key={label} type="button" size="sm" variant={date === value ? "secondary" : "ghost"} aria-pressed={date === value} className="h-9 px-3" onClick={() => form.setValue("date", value, { shouldValidate: true })}>
                      {label}
                    </Button>
                  );
                })}
              </div>
            </FormRow>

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

            <div className="rounded-md border">
              <button
                type="button"
                aria-expanded={showMore}
                aria-controls="tx-more"
                onClick={() => setShowMore((v) => !v)}
                className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span>
                  Más detalles <span className="text-xs">· estado, {needsDestination ? "" : "método de pago, "}{needsCategory ? "subcategoría, " : ""}notas</span>
                </span>
                <ChevronDown className={cn("size-4 shrink-0 transition-transform", showMore && "rotate-180")} aria-hidden />
              </button>
              {showMore && (
                <div id="tx-more" className="grid gap-4 border-t p-3">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <FormRow label="Estado" htmlFor="tx-status" hint="Pendiente: aún no aparece en tu banco; no cuenta en el saldo confirmado.">
                      <Controller
                        control={form.control}
                        name="status"
                        render={({ field }) => (
                          <SelectField id="tx-status" value={field.value} onChange={(v) => field.onChange(v)} options={TRANSACTION_STATUSES.map((s) => ({ value: s, label: TRANSACTION_STATUS_LABEL[s] }))} />
                        )}
                      />
                    </FormRow>
                    {!needsDestination && (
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
                    {needsCategory && (
                      <FormRow label="Subcategoría" htmlFor="tx-sub" optional>
                        <Controller
                          control={form.control}
                          name="subcategoryId"
                          render={({ field }) => (
                            <SelectField id="tx-sub" value={field.value} onChange={(v) => field.onChange(v)} options={subcategoryOptions} noneLabel="Sin subcategoría" disabled={!categoryId} />
                          )}
                        />
                      </FormRow>
                    )}
                  </div>
                  <FormRow label="Notas" htmlFor="tx-notes" optional>
                    <Textarea id="tx-notes" rows={2} {...form.register("notes")} />
                  </FormRow>
                </div>
              )}
            </div>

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

            <DialogFooter className="sticky bottom-0 z-10">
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
