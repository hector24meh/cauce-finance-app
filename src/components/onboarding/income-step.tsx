"use client";

import { useMemo, useState, useTransition } from "react";
import { CalendarDays, Loader2, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { ChoiceCard } from "@/components/onboarding/choice-card";
import { deleteRecurringAction, saveRecurringAction } from "@/features/recurring/actions";
import { parseISODate, toISODate } from "@/lib/dates";
import { nextMonthDay, nextSemimonthlyDay, nextWeekday } from "@/lib/finance/pay-cycle";
import { formatDate, formatMoney } from "@/lib/format";
import type { RecurringInput } from "@/schemas/recurring";
import type { OnboardingRule, OnboardingState } from "@/services/onboarding-service";

const WEEKDAYS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const KIND_LABEL = { SALARY: "Nómina", BONUS: "Bono o aguinaldo", COMMISSION: "Comisiones", OTHER: "Otro ingreso" } as const;
type Kind = keyof typeof KIND_LABEL;
type Choice = "WEEKLY" | "SEMIMONTHLY" | "MONTHLY" | "OTHER";
const OTHER_FREQUENCIES = [
  ["BIWEEKLY", "Cada 14 días (catorcenal)"],
  ["BIMONTHLY", "Cada 2 meses"],
  ["QUARTERLY", "Cada 3 meses"],
  ["ANNUAL", "Una vez al año (p. ej. aguinaldo)"],
] as const;

export const FREQUENCY_TEXT: Record<string, string> = {
  WEEKLY: "semanal",
  BIWEEKLY: "catorcenal",
  SEMIMONTHLY: "quincenal",
  MONTHLY: "mensual",
  BIMONTHLY: "bimestral",
  QUARTERLY: "trimestral",
  ANNUAL: "anual",
};

export function scheduleText(r: { frequency: string; startDate: string; monthDays: number[] }) {
  const start = parseISODate(r.startDate);
  const day = (d: number) => (d >= 31 ? "último día" : `día ${d}`);
  switch (r.frequency) {
    case "WEEKLY":
      return `Cada ${WEEKDAYS[start.getUTCDay()].toLowerCase()}`;
    case "SEMIMONTHLY": {
      const [a, b] = r.monthDays.length === 2 ? r.monthDays : [15, 31];
      return `El ${day(a)} y el ${day(b)} de cada mes`;
    }
    case "MONTHLY":
      return `El ${day(r.monthDays[0] ?? start.getUTCDate())} de cada mes`;
    default:
      return `${FREQUENCY_TEXT[r.frequency] ?? r.frequency}, a partir del ${formatDate(start)}`;
  }
}

interface Draft {
  id: string | null;
  kind: Kind;
  description: string;
  amount: string;
  accountId: string;
  choice: Choice;
  weekday: number;
  days: [number, number];
  monthDay: number;
  other: (typeof OTHER_FREQUENCIES)[number][0];
  nextDate: string;
  isVariable: boolean;
}

function fromRule(r: OnboardingRule): Draft {
  const start = parseISODate(r.startDate);
  const choice: Choice = r.frequency === "WEEKLY" || r.frequency === "SEMIMONTHLY" || r.frequency === "MONTHLY" ? r.frequency : "OTHER";
  return {
    id: r.id,
    kind: (r.incomeKind as Kind) ?? "OTHER",
    description: r.description,
    amount: r.amount,
    accountId: r.accountId,
    choice,
    weekday: start.getUTCDay(),
    days: r.monthDays.length === 2 ? [r.monthDays[0], r.monthDays[1]] : [15, 31],
    monthDay: r.monthDays[0] ?? start.getUTCDate(),
    other: (OTHER_FREQUENCIES.find(([f]) => f === r.frequency)?.[0] ?? "BIWEEKLY") as Draft["other"],
    nextDate: r.startDate,
    isVariable: r.isVariable,
  };
}

/** Paso de ingresos: la nómina principal y, opcionalmente, otras fuentes (bonos, comisiones…). */
export function IncomeStep({ state, today }: { state: OnboardingState; today: string }) {
  const [pending, start] = useTransition();
  const cash = state.accounts.filter((a) => a.type !== "CREDIT_CARD");
  const salary = state.categories.find((c) => c.kind === "INCOME" && /salario/i.test(c.name));
  const otherIncome = state.categories.find((c) => c.kind === "INCOME" && /otros ingresos/i.test(c.name)) ?? state.categories.find((c) => c.kind === "INCOME");
  const blank = (kind: Kind): Draft => ({
    id: null,
    kind,
    description: kind === "SALARY" && state.incomes.length === 0 ? "Nómina" : KIND_LABEL[kind],
    amount: "",
    accountId: cash[0]?.id ?? "",
    choice: kind === "BONUS" ? "OTHER" : "SEMIMONTHLY",
    weekday: 5,
    days: [15, 31],
    monthDay: 30,
    other: kind === "BONUS" ? "ANNUAL" : "BIWEEKLY",
    nextDate: kind === "BONUS" ? `${today.slice(0, 4)}-12-20` : today,
    isVariable: kind === "COMMISSION",
  });
  const [draft, setDraft] = useState<Draft | null>(state.incomes.length === 0 ? blank("SALARY") : null);
  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const suggestions = state.suggestions.filter((s) => s.type === "INCOME");

  const preview = useMemo(() => {
    if (!draft) return null;
    const t = parseISODate(today);
    if (draft.choice === "WEEKLY") return nextWeekday(t, draft.weekday);
    if (draft.choice === "SEMIMONTHLY") return nextSemimonthlyDay(t, draft.days);
    if (draft.choice === "MONTHLY") return nextMonthDay(t, draft.monthDay);
    return draft.nextDate ? parseISODate(draft.nextDate) : null;
  }, [draft, today]);

  function save() {
    if (!draft) return;
    if (!draft.accountId) return toast.error("Primero agrega la cuenta donde recibes tu dinero");
    if (!preview) return toast.error("Indica la fecha del próximo pago");
    const category = draft.kind === "OTHER" ? otherIncome : (salary ?? otherIncome);
    const sub = category?.subcategories.find((s) => (draft.kind === "BONUS" ? /aguinaldo|bono/i : draft.kind === "COMMISSION" ? /bono/i : /n[oó]mina/i).test(s.name));
    const frequency = draft.choice === "OTHER" ? draft.other : draft.choice;
    const input: RecurringInput = {
      description: draft.description.trim() || KIND_LABEL[draft.kind],
      amount: draft.amount.replace(/[$,\s]/g, ""),
      type: "INCOME",
      categoryId: category?.id ?? null,
      subcategoryId: sub?.id ?? null,
      accountId: draft.accountId,
      destinationAccountId: null,
      paymentMethod: "TRANSFER",
      frequency,
      startDate: toISODate(preview),
      endDate: null,
      // Cada pago se genera como PENDIENTE en su fecha: no cuenta como recibido hasta que lo confirmes.
      autoCreate: true,
      isActive: true,
      notes: null,
      reminderDaysBefore: null,
      isVariable: draft.isVariable,
      incomeKind: draft.kind,
      monthDays: draft.choice === "SEMIMONTHLY" ? [...draft.days] : draft.choice === "MONTHLY" ? [draft.monthDay] : [],
    };
    start(async () => {
      const r = await saveRecurringAction(draft.id, input);
      if (!r.ok) {
        toast.error(r.fieldErrors?.amount?.[0] ? `Monto: ${r.fieldErrors.amount[0]}` : r.error);
        return;
      }
      toast.success(draft.id ? "Ingreso actualizado" : "Ingreso agregado");
      setDraft(null);
    });
  }

  function remove(id: string) {
    start(async () => {
      const r = await deleteRecurringAction(id);
      if (r.ok) toast.success("Ingreso eliminado");
      else toast.error(r.error);
    });
  }

  return (
    <div className="space-y-6">
      {state.incomes.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {state.incomes.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <CalendarDays className="size-4 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{r.description} <span className="font-normal text-muted-foreground">· {KIND_LABEL[(r.incomeKind as Kind) ?? "OTHER"]}{r.isVariable ? " · variable" : ""}</span></p>
                <p className="text-xs text-muted-foreground">{scheduleText(r)} · a {r.account}</p>
              </div>
              <span className="text-sm font-medium tabular">{formatMoney(r.amount)}</span>
              <Button size="icon" variant="ghost" aria-label={`Editar ${r.description}`} onClick={() => setDraft(fromRule(r))}><Pencil /></Button>
              <Button size="icon" variant="ghost" aria-label={`Eliminar ${r.description}`} disabled={pending} onClick={() => remove(r.id)}><Trash2 /></Button>
            </li>
          ))}
        </ul>
      )}

      {suggestions.length > 0 && !draft && (
        <div className="rounded-lg border bg-subtle/60 p-4">
          <p className="flex items-center gap-2 text-sm font-medium"><Sparkles className="size-4 text-primary" aria-hidden /> Detectamos ingresos que se repiten en tus estados de cuenta</p>
          <ul className="mt-3 space-y-2">
            {suggestions.map((s) => (
              <li key={s.key} className="flex flex-wrap items-center gap-3 text-sm">
                <span className="min-w-0 flex-1 truncate">{s.description} <span className="text-muted-foreground">· {FREQUENCY_TEXT[s.frequency]} · {s.occurrences} pagos{s.variable ? " · monto variable" : ""}</span></span>
                <span className="tabular">{formatMoney(s.amount)}</span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const next = parseISODate(s.nextDate);
                    setDraft({
                      ...blank("SALARY"),
                      description: /n[oó]mina/i.test(s.description) ? "Nómina" : s.description.slice(0, 60),
                      amount: s.amount,
                      accountId: cash.some((a) => a.id === s.accountId) ? s.accountId : (cash[0]?.id ?? ""),
                      choice: s.frequency === "BIWEEKLY" ? "OTHER" : s.frequency,
                      other: "BIWEEKLY",
                      weekday: next.getUTCDay(),
                      monthDay: next.getUTCDate(),
                      nextDate: s.nextDate,
                      isVariable: s.variable,
                    });
                  }}
                >
                  Revisar y agregar
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {draft ? (
        <div className="space-y-5 rounded-lg border p-4 sm:p-5">
          {state.incomes.length > 0 || draft.kind !== "SALARY" ? (
            <FormRow label="Tipo de ingreso" htmlFor="inc-kind">
              <SelectField id="inc-kind" value={draft.kind} onChange={(v) => v && set({ kind: v as Kind, isVariable: v === "COMMISSION" })} options={(Object.keys(KIND_LABEL) as Kind[]).map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
            </FormRow>
          ) : null}

          <fieldset>
            <legend className="mb-2 text-sm font-medium">¿Con qué frecuencia lo recibes?</legend>
            <div role="radiogroup" aria-label="Frecuencia del ingreso" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  ["WEEKLY", "Semanal", "Cada semana"],
                  ["SEMIMONTHLY", "Quincenal", "Dos veces al mes"],
                  ["MONTHLY", "Mensual", "Una vez al mes"],
                  ["OTHER", "Otra", "Catorcenal, anual…"],
                ] as const
              ).map(([value, label, hint]) => (
                <ChoiceCard key={value} compact selected={draft.choice === value} onSelect={() => set({ choice: value })} title={label} description={hint} />
              ))}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label={draft.choice === "SEMIMONTHLY" ? "Monto de cada pago" : "Monto habitual"} htmlFor="inc-amount" hint={draft.isVariable ? "Pon un promedio; se tomará como estimado." : "Lo que te depositan (neto), p. ej. 8,500"}>
              <Input id="inc-amount" inputMode="decimal" className="tabular" placeholder="0.00" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} />
            </FormRow>
            <FormRow label="Descripción" htmlFor="inc-desc" hint="p. ej. Nómina Empresa, Comisiones">
              <Input id="inc-desc" value={draft.description} onChange={(e) => set({ description: e.target.value })} />
            </FormRow>
          </div>

          {draft.choice === "WEEKLY" && (
            <FormRow label="Día de la semana en que te pagan" htmlFor="inc-weekday">
              <SelectField id="inc-weekday" value={String(draft.weekday)} onChange={(v) => v && set({ weekday: Number(v) })} options={WEEKDAYS.map((w, i) => ({ value: String(i), label: w }))} />
            </FormRow>
          )}
          {draft.choice === "SEMIMONTHLY" && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Días del mes en que te pagan</p>
              <div className="flex flex-wrap gap-2">
                {([[15, 31], [10, 25], [1, 15], [14, 28]] as [number, number][]).map(([a, b]) => (
                  <Button key={`${a}-${b}`} type="button" size="sm" variant={draft.days[0] === a && draft.days[1] === b ? "secondary" : "outline"} aria-pressed={draft.days[0] === a && draft.days[1] === b} onClick={() => set({ days: [a, b] })}>
                    {a} y {b === 31 ? "último día" : b}
                  </Button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Otros días:</span>
                <Input aria-label="Primer día de pago" inputMode="numeric" className="w-16 tabular" value={draft.days[0]} onChange={(e) => set({ days: [Math.min(31, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)), draft.days[1]] })} />
                <span>y</span>
                <Input aria-label="Segundo día de pago" inputMode="numeric" className="w-16 tabular" value={draft.days[1]} onChange={(e) => set({ days: [draft.days[0], Math.min(31, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1))] })} />
              </div>
              <p className="text-xs text-muted-foreground">Usa 31 para «último día»: en meses de 28 o 30 días se toma el último.</p>
            </div>
          )}
          {draft.choice === "MONTHLY" && (
            <FormRow label="Día del mes en que te pagan" htmlFor="inc-day" hint="Si el mes tiene menos días (p. ej. febrero), se toma el último día.">
              <Input id="inc-day" inputMode="numeric" className="w-24 tabular" value={draft.monthDay} onChange={(e) => set({ monthDay: Math.min(31, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)) })} />
            </FormRow>
          )}
          {draft.choice === "OTHER" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormRow label="Periodicidad" htmlFor="inc-other">
                <SelectField id="inc-other" value={draft.other} onChange={(v) => v && set({ other: v as Draft["other"] })} options={OTHER_FREQUENCIES.map(([value, label]) => ({ value, label }))} />
              </FormRow>
              <FormRow label="Fecha del próximo pago" htmlFor="inc-next">
                <Input id="inc-next" type="date" min={today} value={draft.nextDate} onChange={(e) => set({ nextDate: e.target.value })} />
              </FormRow>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Cuenta donde lo recibes" htmlFor="inc-account">
              <SelectField id="inc-account" value={draft.accountId || null} onChange={(v) => v && set({ accountId: v })} options={cash.map((a) => ({ value: a.id, label: a.name, color: a.color }))} placeholder="Agrega una cuenta primero" />
            </FormRow>
            <label className="flex items-start gap-2.5 self-end pb-2 text-sm">
              <Checkbox checked={draft.isVariable} onCheckedChange={(v) => set({ isVariable: v === true })} className="mt-0.5" />
              <span>El monto cambia cada vez<span className="block text-xs text-muted-foreground">Comisiones, horas extra u honorarios.</span></span>
            </label>
          </div>

          {preview && (
            <p className="rounded-md bg-secondary px-3 py-2 text-sm">
              Próximo pago estimado: <span className="font-medium">{formatDate(preview)}</span>. Cauce lo anotará como <span className="font-medium">pendiente</span> ese día; sólo contará como dinero disponible cuando confirmes que llegó (o cuando aparezca en tu banco o correo).
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={save} disabled={pending || !draft.amount}>{pending && <Loader2 className="animate-spin" />}{draft.id ? "Guardar cambios" : "Guardar ingreso"}</Button>
            {(state.incomes.length > 0 || draft.id) && <Button type="button" variant="ghost" onClick={() => setDraft(null)}>Cancelar</Button>}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setDraft(blank(state.incomes.length === 0 ? "SALARY" : "OTHER"))}><Plus /> {state.incomes.length === 0 ? "Agregar mi nómina" : "Agregar otro ingreso"}</Button>
          {state.incomes.length > 0 && <Button variant="ghost" onClick={() => setDraft(blank("BONUS"))}><Plus /> Bono o aguinaldo</Button>}
        </div>
      )}
    </div>
  );
}
