"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Controller } from "react-hook-form";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { DEBT_KIND_LABEL, PAYMENT_FREQUENCY_LABEL } from "@/config/labels";
import { deleteDebtAction, deleteDebtPaymentAction, registerDebtPaymentAction, saveDebtAction, suggestSplitAction } from "@/features/debts/actions";
import { useActionForm } from "@/hooks/use-action-form";
import { fixedPayment, periodicRate } from "@/lib/finance/amortization";
import { formatMoney } from "@/lib/format";
import { DEBT_KINDS, debtPaymentSchema, debtSchema, type DebtInput, type DebtPaymentInput } from "@/schemas/debt";

interface AccountOption { id: string; name: string; color: string }

export function DebtFormDialog({ debtId, initial, accounts, trigger, title }: { debtId?: string; initial: DebtInput; accounts: AccountOption[]; trigger: ReactNode; title: string }) {
  const [open, setOpen] = useState(false);
  const { form, submit, isPending, errors } = useActionForm<DebtInput>({
    schema: debtSchema as never,
    defaultValues: initial,
    action: (v) => saveDebtAction(debtId ?? null, v),
    onSuccess: () => setOpen(false),
  });
  const [amount, rate, term, freq] = form.watch(["originalAmount", "annualInterestRate", "termPeriods", "frequency"]);
  let suggested: string | null = null;
  try {
    if (/^\d+(\.\d+)?$/.test(amount) && /^\d+(\.\d+)?$/.test(rate) && Number(term) > 0) suggested = fixedPayment(amount, periodicRate(rate, freq), Number(term)).toFixed(2);
  } catch {
    suggested = null;
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) form.reset(initial); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>El saldo pendiente se calcula como monto original menos el capital efectivamente pagado.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
          <FormRow label="Nombre" htmlFor="d-name" error={errors.name?.message} className="sm:col-span-2"><Input id="d-name" {...form.register("name")} /></FormRow>
          <FormRow label="Tipo" htmlFor="d-kind">
            <Controller control={form.control} name="kind" render={({ field }) => (
              <SelectField id="d-kind" value={field.value} onChange={(v) => field.onChange(v)} options={DEBT_KINDS.map((k) => ({ value: k, label: DEBT_KIND_LABEL[k] }))} />
            )} />
          </FormRow>
          <FormRow label="Acreedor" htmlFor="d-lender" optional><Input id="d-lender" {...form.register("lender")} /></FormRow>
          <FormRow label="Monto original" htmlFor="d-amount" error={errors.originalAmount?.message}><Input id="d-amount" inputMode="decimal" className="tabular" {...form.register("originalAmount")} /></FormRow>
          <FormRow label="Tasa anual (%)" htmlFor="d-rate" error={errors.annualInterestRate?.message}><Input id="d-rate" inputMode="decimal" className="tabular" {...form.register("annualInterestRate")} /></FormRow>
          <FormRow label="Plazo (número de pagos)" htmlFor="d-term" error={errors.termPeriods?.message}><Input id="d-term" type="number" {...form.register("termPeriods")} /></FormRow>
          <FormRow label="Frecuencia" htmlFor="d-freq">
            <Controller control={form.control} name="frequency" render={({ field }) => (
              <SelectField id="d-freq" value={field.value} onChange={(v) => field.onChange(v)} options={(["MONTHLY", "BIWEEKLY", "WEEKLY"] as const).map((f) => ({ value: f, label: PAYMENT_FREQUENCY_LABEL[f] }))} />
            )} />
          </FormRow>
          <FormRow label="Fecha de inicio" htmlFor="d-start" error={errors.startDate?.message}><Input id="d-start" type="date" {...form.register("startDate")} /></FormRow>
          <FormRow label="Primer pago" htmlFor="d-first" error={errors.firstPaymentDate?.message}><Input id="d-first" type="date" {...form.register("firstPaymentDate")} /></FormRow>
          <FormRow label="Pago periódico" htmlFor="d-pay" optional error={errors.paymentAmount?.message} hint={suggested ? `Calculado: ${formatMoney(suggested)}. Déjalo vacío para usarlo.` : "Se calcula si lo dejas vacío."}>
            <Input id="d-pay" inputMode="decimal" className="tabular" {...form.register("paymentAmount")} />
          </FormRow>
          <FormRow label="Cuenta de pago" htmlFor="d-acc" optional>
            <Controller control={form.control} name="paymentAccountId" render={({ field }) => (
              <SelectField id="d-acc" value={field.value} onChange={(v) => field.onChange(v)} noneLabel="Sin definir" options={accounts.map((a) => ({ value: a.id, label: a.name, color: a.color }))} />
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

export function DebtPaymentDialog({ debt, accounts, today, trigger }: { debt: { id: string; name: string; paymentAmount: string; paymentAccountId: string | null }; accounts: AccountOption[]; today: string; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(false);
  const [preview, setPreview] = useState<{ principal: string; interest: string } | null>(null);
  const initial: DebtPaymentInput = { debtId: debt.id, date: today, amount: debt.paymentAmount, fromAccountId: debt.paymentAccountId ?? accounts[0]?.id ?? "", isExtra: false, principal: null, interest: null, notes: null };
  const { form, submit, isPending, errors } = useActionForm<DebtPaymentInput>({
    schema: debtPaymentSchema as never,
    defaultValues: initial,
    action: (v) => registerDebtPaymentAction(manual ? v : { ...v, principal: null, interest: null }),
    onSuccess: () => setOpen(false),
  });
  const [amount, isExtra] = form.watch(["amount", "isExtra"]);

  useEffect(() => {
    if (!open || manual || !/^\d{1,12}(\.\d{1,2})?$/.test(amount)) return setPreview(null);
    const t = setTimeout(async () => {
      const r = await suggestSplitAction(debt.id, amount, isExtra);
      setPreview(r.ok ? r.data : null);
    }, 250);
    return () => clearTimeout(t);
  }, [amount, isExtra, manual, open, debt.id]);

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { form.reset(initial); setManual(false); } }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Registrar pago · {debt.name}</DialogTitle>
          <DialogDescription>El capital reduce la deuda (no es gasto); el interés se registra como gasto financiero.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="Monto pagado" htmlFor="dp-amount" error={errors.amount?.message}><Input id="dp-amount" inputMode="decimal" className="tabular" {...form.register("amount")} /></FormRow>
            <FormRow label="Fecha" htmlFor="dp-date" error={errors.date?.message}><Input id="dp-date" type="date" {...form.register("date")} /></FormRow>
          </div>
          <FormRow label="Desde la cuenta" htmlFor="dp-acc" error={errors.fromAccountId?.message}>
            <Controller control={form.control} name="fromAccountId" render={({ field }) => (
              <SelectField id="dp-acc" value={field.value} onChange={(v) => field.onChange(v)} options={accounts.map((a) => ({ value: a.id, label: a.name, color: a.color }))} />
            )} />
          </FormRow>
          <label className="flex items-start gap-2.5 text-sm">
            <Controller control={form.control} name="isExtra" render={({ field }) => <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" />} />
            <span>Aportación extraordinaria a capital<span className="block text-xs text-muted-foreground">Se aplica íntegra al capital, adicional al pago del periodo.</span></span>
          </label>
          <label className="flex items-center gap-2.5 text-sm">
            <Checkbox checked={manual} onCheckedChange={(c) => setManual(c === true)} /> Capturar desglose del banco manualmente
          </label>
          {manual ? (
            <div className="grid grid-cols-2 gap-3">
              <FormRow label="Capital" htmlFor="dp-principal" error={errors.principal?.message}><Input id="dp-principal" inputMode="decimal" className="tabular" {...form.register("principal")} /></FormRow>
              <FormRow label="Interés" htmlFor="dp-interest" error={errors.interest?.message}><Input id="dp-interest" inputMode="decimal" className="tabular" {...form.register("interest")} /></FormRow>
            </div>
          ) : (
            preview && (
              <dl className="grid grid-cols-2 gap-3 rounded-md bg-subtle p-3 text-sm">
                <div><dt className="text-xs text-muted-foreground">A capital</dt><dd className="font-medium tabular">{formatMoney(preview.principal)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Intereses</dt><dd className="font-medium tabular">{formatMoney(preview.interest)}</dd></div>
              </dl>
            )
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={isPending}>{isPending && <Loader2 className="animate-spin" />} Registrar pago</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteDebtButton({ debtId, name, trigger }: { debtId: string; name: string; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      <ConfirmDialog open={open} onOpenChange={setOpen} title={`¿Eliminar "${name}"?`} description="Se eliminarán sus pagos y las transacciones asociadas; los saldos de tus cuentas se recalcularán." confirmLabel="Eliminar deuda"
        onConfirm={async () => { const r = await deleteDebtAction(debtId); if (r.ok) toast.success(r.message); else toast.error(r.error); return r.ok; }} />
    </>
  );
}

export function DeleteDebtPaymentButton({ paymentId, trigger }: { paymentId: string; trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      <ConfirmDialog open={open} onOpenChange={setOpen} title="¿Eliminar este pago?" description="Se eliminan las transacciones de capital e intereses ligadas y el saldo de la deuda aumenta." confirmLabel="Eliminar pago"
        onConfirm={async () => { const r = await deleteDebtPaymentAction(paymentId); if (r.ok) toast.success(r.message); else toast.error(r.error); return r.ok; }} />
    </>
  );
}
