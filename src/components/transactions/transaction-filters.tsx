"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FormRow } from "@/components/shared/form-row";
import { SelectField, type SelectOption } from "@/components/shared/select-field";
import { TRANSACTION_STATUS_LABEL, TRANSACTION_TYPE_LABEL } from "@/config/labels";
import { TRANSACTION_TYPES } from "@/lib/finance/ledger";
import { TRANSACTION_STATUSES } from "@/schemas/transaction";

const ADVANCED = ["status", "min", "max", "from", "to"] as const;

/** Filtros sincronizados con la URL: compartibles, recargables y aplicados en servidor. */
export function TransactionFilters({ accounts, categories }: { accounts: SelectOption[]; categories: SelectOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");

  function update(patch: Record<string, string | null>) {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    sp.delete("page");
    start(() => router.replace(`${pathname}?${sp.toString()}`, { scroll: false }));
  }

  // Búsqueda con espera de 300 ms para no consultar en cada tecla.
  useEffect(() => {
    if (q === (params.get("q") ?? "")) return;
    const t = setTimeout(() => update({ q: q || null }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const advancedCount = ADVANCED.filter((k) => params.get(k)).length;
  const anyFilter = [...params.keys()].some((k) => !["page", "sort", "dir", "pageSize"].includes(k));

  return (
    <div className="flex flex-wrap items-center gap-2" data-pending={pending || undefined}>
      <div className="relative w-full sm:w-64">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar descripción o notas" className="pl-8" aria-label="Buscar movimientos" />
      </div>
      <SelectField
        id="f-type"
        aria-label="Tipo"
        className="w-[150px]"
        value={params.get("type")}
        onChange={(v) => update({ type: v })}
        noneLabel="Todos los tipos"
        options={TRANSACTION_TYPES.map((t) => ({ value: t, label: TRANSACTION_TYPE_LABEL[t] }))}
      />
      <SelectField id="f-account" aria-label="Cuenta" className="w-[170px]" value={params.get("accountId")} onChange={(v) => update({ accountId: v })} noneLabel="Todas las cuentas" options={accounts} />
      <SelectField id="f-category" aria-label="Categoría" className="w-[170px]" value={params.get("categoryId")} onChange={(v) => update({ categoryId: v })} noneLabel="Todas las categorías" options={categories} />
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline">
            <SlidersHorizontal /> Más filtros
            {advancedCount > 0 && <span className="rounded bg-primary px-1.5 text-[10px] text-primary-foreground tabular">{advancedCount}</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80">
          <AdvancedFilters params={params} onApply={update} />
        </PopoverContent>
      </Popover>
      {anyFilter && (
        <Button
          variant="ghost"
          onClick={() => {
            setQ("");
            start(() => router.replace(pathname, { scroll: false }));
          }}
        >
          <X /> Limpiar
        </Button>
      )}
    </div>
  );
}

function AdvancedFilters({ params, onApply }: { params: URLSearchParams; onApply: (p: Record<string, string | null>) => void }) {
  const [values, setValues] = useState({
    status: params.get("status"),
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
    min: params.get("min") ?? "",
    max: params.get("max") ?? "",
  });
  const set = (k: keyof typeof values) => (v: string | null) => setValues((s) => ({ ...s, [k]: v }));
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onApply({ status: values.status, from: values.from || null, to: values.to || null, min: values.min || null, max: values.max || null });
      }}
    >
      <FormRow label="Estado" htmlFor="f-status">
        <SelectField id="f-status" value={values.status} onChange={set("status")} noneLabel="Todos" options={TRANSACTION_STATUSES.map((s) => ({ value: s, label: TRANSACTION_STATUS_LABEL[s] }))} />
      </FormRow>
      <div className="grid grid-cols-2 gap-2">
        <FormRow label="Desde" htmlFor="f-from"><Input id="f-from" type="date" value={values.from} onChange={(e) => set("from")(e.target.value)} /></FormRow>
        <FormRow label="Hasta" htmlFor="f-to"><Input id="f-to" type="date" value={values.to} onChange={(e) => set("to")(e.target.value)} /></FormRow>
        <FormRow label="Monto mínimo" htmlFor="f-min"><Input id="f-min" inputMode="decimal" value={values.min} onChange={(e) => set("min")(e.target.value)} /></FormRow>
        <FormRow label="Monto máximo" htmlFor="f-max"><Input id="f-max" inputMode="decimal" value={values.max} onChange={(e) => set("max")(e.target.value)} /></FormRow>
      </div>
      <Button type="submit">Aplicar</Button>
    </form>
  );
}
