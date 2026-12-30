"use client";

import { useMemo, useState, useTransition } from "react";
import { Loader2, Pencil, Plus, Receipt, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { FREQUENCY_TEXT, scheduleText } from "@/components/onboarding/income-step";
import { ACCOUNT_TYPE_LABEL, PAYMENT_METHOD_LABEL } from "@/config/labels";
import { deleteRecurringAction, saveRecurringAction } from "@/features/recurring/actions";
import { parseISODate, toISODate } from "@/lib/dates";
import { nextMonthDay } from "@/lib/finance/pay-cycle";
import { formatDate, formatMoney } from "@/lib/format";
import { sumBy } from "@/lib/money";
import type { RecurringInput } from "@/schemas/recurring";
import type { OnboardingRule, OnboardingState } from "@/services/onboarding-service";

/** Tipos de pago fijo frecuentes: prellenan nombre y categoría (siempre editables). */
const PRESETS: { label: string; name: string; category: string; sub?: RegExp; card?: boolean }[] = [
  { label: "Renta o hipoteca", name: "Renta", category: "Vivienda", sub: /renta/i },
  { label: "Mensualidad del auto", name: "Mensualidad del automóvil", category: "Transporte" },
  { label: "Luz, agua o gas", name: "Servicios del hogar", category: "Servicios", sub: /luz/i },
  { label: "Internet", name: "Internet", category: "Servicios", sub: /internet/i },
  { label: "Teléfono", name: "Plan de celular", category: "Servicios", sub: /tel[eé]fono/i },
  { label: "Gimnasio", name: "Gimnasio", category: "Salud", sub: /gimnasio/i },
  { label: "Suscripciones", name: "Streaming", category: "Suscripciones", sub: /streaming/i },
  { label: "Crédito personal", name: "Crédito personal", category: "Otros" },
  { label: "Tarjeta de crédito", name: "Pago de tarjeta", category: "", card: true },
  { label: "Seguros", name: "Seguro", category: "Seguros" },
  { label: "Escuela o cursos", name: "Colegiatura", category: "Educación", sub: /cursos/i },
  { label: "Otro", name: "", category: "Otros" },
];
const FREQUENCIES = ["MONTHLY", "WEEKLY", "BIWEEKLY", "SEMIMONTHLY", "BIMONTHLY", "QUARTERLY", "ANNUAL"] as const;
const DAY_BASED = new Set(["MONTHLY", "BIMONTHLY", "QUARTERLY", "ANNUAL"]);
const METHODS = ["DIRECT_DEBIT", "TRANSFER", "DEBIT_CARD", "CREDIT_CARD", "CASH"] as const;

interface Draft {
  id: string | null;
  card: boolean;
  description: string;
  notes: string;
  amount: string;
  categoryId: string | null;
  subcategoryId: string | null;
  frequency: (typeof FREQUENCIES)[number];
  dueDay: number;
  nextDate: string;
  accountId: string;
  destinationAccountId: string | null;
  paymentMethod: RecurringInput["paymentMethod"] | null;
  reminderDaysBefore: number | null;
}

export function PaymentsStep({ state, today, noFixedPayments, onNoFixedPayments }: { state: OnboardingState; today: string; noFixedPayments: boolean; onNoFixedPayments: (v: boolean) => void }) {
  const [pending, start] = useTransition();
  const expenseCats = state.categories.filter((c) => c.kind === "EXPENSE");
  const payFrom = state.accounts.filter((a) => a.type !== "CREDIT_CARD");
  const cards = state.accounts.filter((a) => a.type === "CREDIT_CARD");
  const blank = (): Draft => ({
    id: null, card: false, description: "", notes: "", amount: "", categoryId: null, subcategoryId: null, frequency: "MONTHLY", dueDay: 15, nextDate: today,
    accountId: payFrom[0]?.id ?? state.accounts[0]?.id ?? "", destinationAccountId: null, paymentMethod: null, reminderDaysBefore: 3,
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const suggestions = state.suggestions.filter((s) => s.type === "EXPENSE");
  const monthlyTotal = useMemo(() => sumBy(state.payments, (p) => p.monthly), [state.payments]);

  function preset(p: (typeof PRESETS)[number]) {
    const cat = expenseCats.find((c) => c.name === p.category);
    setDraft({
      ...blank(),
      card: !!p.card,
      description: p.name,
      categoryId: p.card ? null : (cat?.id ?? null),
      subcategoryId: p.sub ? (cat?.subcategories.find((s) => p.sub!.test(s.name))?.id ?? null) : null,
      destinationAccountId: p.card ? (cards[0]?.id ?? null) : null,
      paymentMethod: p.card ? "TRANSFER" : null,
    });
  }

  function edit(r: OnboardingRule) {
    const startDate = parseISODate(r.startDate);
    setDraft({
      id: r.id, card: r.type === "CARD_PAYMENT", description: r.description, notes: r.notes ?? "", amount: r.amount, categoryId: r.categoryId, subcategoryId: r.subcategoryId,
      frequency: (FREQUENCIES as readonly string[]).includes(r.frequency) ? (r.frequency as Draft["frequency"]) : "MONTHLY",
      dueDay: r.monthDays[0] ?? startDate.getUTCDate(), nextDate: r.startDate, accountId: r.accountId, destinationAccountId: r.destinationAccountId,
      paymentMethod: r.paymentMethod === "OTHER" ? null : r.paymentMethod, reminderDaysBefore: r.reminderDaysBefore,
    });
  }

  const nextDue = draft ? (DAY_BASED.has(draft.frequency) ? nextMonthDay(parseISODate(today), draft.dueDay) : draft.nextDate ? parseISODate(draft.nextDate) : null) : null;

  function save() {
    if (!draft || !nextDue) return;
    if (!draft.description.trim()) return toast.error("Ponle un nombre al pago");
    if (draft.card && !draft.destinationAccountId) return toast.error("Elige la tarjeta que pagas (agrégala en el paso «Tus cuentas»)");
    if (!draft.card && !draft.categoryId) return toast.error("Elige una categoría");
    const input: RecurringInput = {
      description: draft.description.trim(),
      amount: draft.amount.replace(/[$,\s]/g, ""),
      type: draft.card ? "CARD_PAYMENT" : "EXPENSE",
      categoryId: draft.card ? null : draft.categoryId,
      subcategoryId: draft.card ? null : draft.subcategoryId,
      accountId: draft.accountId,
      destinationAccountId: draft.card ? draft.destinationAccountId : null,
      paymentMethod: draft.paymentMethod ?? "OTHER",
      frequency: draft.frequency,
      startDate: toISODate(nextDue),
      endDate: null,
      autoCreate: true,
      isActive: true,
      notes: draft.notes.trim() || null,
      reminderDaysBefore: draft.reminderDaysBefore,
      isVariable: false,
      incomeKind: null,
      monthDays: DAY_BASED.has(draft.frequency) ? [draft.dueDay] : [],
    };
    start(async () => {
      const r = await saveRecurringAction(draft.id, input);
      if (!r.ok) {
        toast.error(r.fieldErrors?.amount?.[0] ? `Monto: ${r.fieldErrors.amount[0]}` : r.error);
        return;
      }
      toast.success(draft.id ? "Pago actualizado" : "Pago fijo agregado");
      onNoFixedPayments(false);
      setDraft(null);
    });
  }

  function remove(id: string) {
    start(async () => {
      const r = await deleteRecurringAction(id);
      if (r.ok) toast.success("Pago eliminado");
      else toast.error(r.error);
    });
  }

  const subOptions = expenseCats.find((c) => c.id === draft?.categoryId)?.subcategories.map((s) => ({ value: s.id, label: s.name })) ?? [];

  return (
    <div className="space-y-6">
      {state.payments.length > 0 && (
        <div>
          <ul className="divide-y rounded-lg border">
            {state.payments.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Receipt className="size-4 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{r.description} <span className="font-normal text-muted-foreground">· {r.type === "CARD_PAYMENT" ? "Pago de tarjeta" : (r.category?.name ?? "Sin categoría")}</span></p>
                  <p className="text-xs text-muted-foreground">{scheduleText(r)} · desde {r.account}{r.reminderDaysBefore === 0 ? " · sin recordatorio" : r.reminderDaysBefore ? ` · aviso ${r.reminderDaysBefore} día(s) antes` : ""}</p>
                </div>
                <span className="text-sm font-medium tabular">{formatMoney(r.amount)}</span>
                <Button size="icon" variant="ghost" aria-label={`Editar ${r.description}`} onClick={() => edit(r)}><Pencil /></Button>
                <Button size="icon" variant="ghost" aria-label={`Eliminar ${r.description}`} disabled={pending} onClick={() => remove(r.id)}><Trash2 /></Button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-right text-sm text-muted-foreground">Total mensual equivalente: <span className="font-medium text-foreground tabular">{formatMoney(monthlyTotal)}</span></p>
        </div>
      )}

      {suggestions.length > 0 && !draft && (
        <div className="rounded-lg border bg-subtle/60 p-4">
          <p className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4 text-primary" aria-hidden /> Posibles pagos fijos detectados en tus estados de cuenta</p>
          <p className="mt-1 text-xs text-muted-foreground">Sólo se agregan si los confirmas.</p>
          <ul className="mt-3 space-y-2">
            {suggestions.map((s) => (
              <li key={s.key} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="min-w-0 flex-1 truncate">{s.description} <span className="text-muted-foreground">· {FREQUENCY_TEXT[s.frequency]} · {s.occurrences} cargos</span></span>
                <span className="tabular">{formatMoney(s.amount)}</span>
                <Button size="sm" variant="outline" onClick={() => {
                  const next = parseISODate(s.nextDate);
                  const cat = expenseCats.find((c) => c.id === s.categoryId);
                  setDraft({ ...blank(), description: s.description.slice(0, 60), amount: s.amount, categoryId: cat?.id ?? null, subcategoryId: s.subcategoryId, frequency: s.frequency, dueDay: next.getUTCDate(), nextDate: s.nextDate, accountId: state.accounts.some((a) => a.id === s.accountId) ? s.accountId : blank().accountId });
                }}>Revisar y agregar</Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {draft ? (
        <div className="space-y-4 rounded-lg border p-4 sm:p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Nombre del pago" htmlFor="pay-name" hint="p. ej. Mensualidad del automóvil">
              <Input id="pay-name" value={draft.description} onChange={(e) => set({ description: e.target.value })} />
            </FormRow>
            <FormRow label="Monto" htmlFor="pay-amount" hint="p. ej. 8,000">
              <Input id="pay-amount" inputMode="decimal" className="tabular" placeholder="0.00" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} />
            </FormRow>
          </div>
          <FormRow label="Descripción" htmlFor="pay-notes" optional hint="p. ej. Pago mensual del financiamiento de mi automóvil">
            <Input id="pay-notes" value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />
          </FormRow>
          <div className="grid gap-4 sm:grid-cols-2">
            {draft.card ? (
              <FormRow label="Tarjeta que pagas" htmlFor="pay-card" hint={cards.length ? undefined : "Agrega tu tarjeta en el paso «Tus cuentas»."}>
                <SelectField id="pay-card" value={draft.destinationAccountId} onChange={(v) => set({ destinationAccountId: v })} options={cards.map((a) => ({ value: a.id, label: a.name, color: a.color }))} placeholder="Selecciona la tarjeta" />
              </FormRow>
            ) : (
              <FormRow label="Categoría" htmlFor="pay-cat">
                <SelectField id="pay-cat" value={draft.categoryId} onChange={(v) => set({ categoryId: v, subcategoryId: null })} options={expenseCats.map((c) => ({ value: c.id, label: c.name, color: c.color }))} />
              </FormRow>
            )}
            {!draft.card && subOptions.length > 0 ? (
              <FormRow label="Subcategoría" htmlFor="pay-sub" optional>
                <SelectField id="pay-sub" value={draft.subcategoryId} onChange={(v) => set({ subcategoryId: v })} noneLabel="Sin subcategoría" options={subOptions} />
              </FormRow>
            ) : <div className="hidden sm:block" />}
            <FormRow label="Frecuencia" htmlFor="pay-freq">
              <SelectField id="pay-freq" value={draft.frequency} onChange={(v) => v && set({ frequency: v as Draft["frequency"] })} options={FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_TEXT[f][0].toUpperCase() + FREQUENCY_TEXT[f].slice(1) }))} />
            </FormRow>
            {DAY_BASED.has(draft.frequency) ? (
              <FormRow label="Día de pago" htmlFor="pay-day" hint="Si el mes es más corto, se toma el último día.">
                <Input id="pay-day" inputMode="numeric" className="w-24 tabular" value={draft.dueDay} onChange={(e) => set({ dueDay: Math.min(31, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)) })} />
              </FormRow>
            ) : (
              <FormRow label="Próxima fecha de pago" htmlFor="pay-next">
                <Input id="pay-next" type="date" min={today} value={draft.nextDate} onChange={(e) => set({ nextDate: e.target.value })} />
              </FormRow>
            )}
            <FormRow label={draft.card ? "Cuenta con la que pagas" : "Cuenta o tarjeta con que pagas"} htmlFor="pay-account">
              <SelectField id="pay-account" value={draft.accountId || null} onChange={(v) => v && set({ accountId: v })} options={(draft.card ? payFrom : state.accounts).map((a) => ({ value: a.id, label: a.name, color: a.color, group: ACCOUNT_TYPE_LABEL[a.type] }))} placeholder="Agrega una cuenta primero" />
            </FormRow>
            <FormRow label="Método de pago" htmlFor="pay-method" optional>
              <SelectField id="pay-method" value={draft.paymentMethod} onChange={(v) => set({ paymentMethod: v as Draft["paymentMethod"] })} noneLabel="Sin especificar" options={METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABEL[m] }))} />
            </FormRow>
            <FormRow label="Recordatorio" htmlFor="pay-remind">
              <SelectField id="pay-remind" value={draft.reminderDaysBefore == null ? null : String(draft.reminderDaysBefore)} onChange={(v) => set({ reminderDaysBefore: v == null ? null : Number(v) })} noneLabel="Según mis preferencias" options={[["0", "Sin recordatorio"], ["1", "1 día antes"], ["3", "3 días antes"], ["5", "5 días antes"], ["7", "Una semana antes"]].map(([value, label]) => ({ value, label }))} />
            </FormRow>
          </div>
          {nextDue && <p className="rounded-md bg-secondary px-3 py-2 text-sm">Próximo vencimiento: <span className="font-medium">{formatDate(nextDue)}</span>. Se anotará como pendiente en su fecha; si después llega el cargo por correo o estado de cuenta, se confirma ese mismo movimiento en lugar de contarlo dos veces.</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={save} disabled={pending || !draft.amount}>{pending && <Loader2 className="animate-spin" />}{draft.id ? "Guardar cambios" : "Guardar pago"}</Button>
            <Button type="button" variant="ghost" onClick={() => setDraft(null)}>Cancelar</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm font-medium">+ Agregar pago fijo</p>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <Button key={p.label} type="button" size="sm" variant="outline" onClick={() => preset(p)} disabled={noFixedPayments}><Plus /> {p.label}</Button>
            ))}
          </div>
          {state.payments.length === 0 && (
            <label className="flex items-center gap-2.5 pt-2 text-sm">
              <Checkbox checked={noFixedPayments} onCheckedChange={(v) => onNoFixedPayments(v === true)} />
              No tengo pagos fijos actualmente
            </label>
          )}
          <p className="text-xs text-muted-foreground">¿Un crédito con tabla de pagos (auto, hipoteca)? Puedes registrarlo después en <span className="font-medium">Deudas y préstamos</span> para ver intereses y saldo; en ese caso no lo agregues también aquí, para no contarlo dos veces.</p>
        </div>
      )}
    </div>
  );
}
