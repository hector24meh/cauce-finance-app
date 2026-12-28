"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { CalendarRange, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FormRow } from "@/components/shared/form-row";
import { SelectField, type SelectOption } from "@/components/shared/select-field";

const MONTHS = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

/**
 * Filtros globales en una sola fila sobre todo el contenido: año, mes, rango, cuenta y categoría.
 * Viven en la URL para que cada indicador y gráfica se calcule en servidor con el mismo corte.
 */
export function GlobalFilters({
  currentYear,
  currentMonth,
  years,
  accounts,
  categories,
  showCategory = true,
}: {
  currentYear: number;
  currentMonth: number;
  years: number[];
  accounts: SelectOption[];
  categories: SelectOption[];
  showCategory?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const isRange = !!(params.get("from") && params.get("to"));
  const year = params.get("year") ?? String(currentYear);
  const month = params.get("month") ?? String(currentMonth);
  const [range, setRange] = useState({ from: params.get("from") ?? "", to: params.get("to") ?? "" });

  function update(patch: Record<string, string | null>) {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    start(() => router.replace(`${pathname}?${sp.toString()}`, { scroll: false }));
  }

  return (
    <div className="mb-6 flex flex-wrap items-center gap-2 transition-opacity data-[pending=true]:opacity-60" data-pending={pending}>
      <SelectField
        id="g-year"
        aria-label="Año"
        className="w-[96px]"
        value={isRange ? null : year}
        placeholder="Año"
        onChange={(v) => update({ year: v, from: null, to: null })}
        options={years.map((y) => ({ value: String(y), label: String(y) }))}
      />
      <SelectField
        id="g-month"
        aria-label="Mes"
        className="w-[140px]"
        value={isRange ? null : month}
        placeholder="Mes"
        onChange={(v) => update({ month: v, year, from: null, to: null })}
        options={[...MONTHS.map((m, i) => ({ value: String(i + 1), label: m })), { value: "all", label: "Todo el año" }]}
      />
      <Popover>
        <PopoverTrigger asChild>
          <Button variant={isRange ? "secondary" : "outline"}>
            <CalendarRange /> {isRange ? `${params.get("from")} → ${params.get("to")}` : "Rango"}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72">
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (range.from && range.to && range.from <= range.to) update({ from: range.from, to: range.to, year: null, month: null });
            }}
          >
            <div className="grid grid-cols-2 gap-2">
              <FormRow label="Desde" htmlFor="g-from"><Input id="g-from" type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /></FormRow>
              <FormRow label="Hasta" htmlFor="g-to"><Input id="g-to" type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></FormRow>
            </div>
            {range.from && range.to && range.from > range.to && <p className="text-xs text-negative">La fecha inicial debe ser anterior a la final.</p>}
            <Button type="submit" disabled={!range.from || !range.to || range.from > range.to}>Aplicar rango</Button>
          </form>
        </PopoverContent>
      </Popover>
      <SelectField id="g-account" aria-label="Cuenta" className="w-[180px]" value={params.get("accountId")} onChange={(v) => update({ accountId: v })} noneLabel="Todas las cuentas" options={accounts} />
      {showCategory && (
        <SelectField id="g-category" aria-label="Categoría" className="w-[180px]" value={params.get("categoryId")} onChange={(v) => update({ categoryId: v })} noneLabel="Todas las categorías" options={categories} />
      )}
      {[...params.keys()].length > 0 && (
        <Button variant="ghost" onClick={() => start(() => router.replace(pathname, { scroll: false }))}>
          <X /> Restablecer
        </Button>
      )}
    </div>
  );
}
