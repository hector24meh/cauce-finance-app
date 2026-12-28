"use client";

import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

export interface SelectOption {
  value: string;
  label: string;
  color?: string;
  group?: string;
  disabled?: boolean;
}

const NONE = "__none__";

interface SelectFieldProps {
  id: string;
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  options: SelectOption[];
  placeholder?: string;
  /** Permite elegir "ninguno" (devuelve null). */
  noneLabel?: string;
  invalid?: boolean;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
}

/** Select accesible sobre Radix, con soporte de grupos, color identificador y valor nulo. */
export function SelectField({ id, value, onChange, options, placeholder = "Selecciona", noneLabel, invalid, disabled, className, ...rest }: SelectFieldProps) {
  const groups = [...new Set(options.map((o) => o.group ?? ""))];
  return (
    <Select value={value ?? (noneLabel ? NONE : "")} onValueChange={(v) => onChange(v === NONE ? null : v)} disabled={disabled}>
      <SelectTrigger id={id} aria-invalid={invalid} aria-label={rest["aria-label"]} className={cn("w-full", className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent position="popper" className="max-h-72">
        {noneLabel && <SelectItem value={NONE}>{noneLabel}</SelectItem>}
        {groups.map((g) => (
          <SelectGroup key={g || "default"}>
            {g && <SelectLabel>{g}</SelectLabel>}
            {options
              .filter((o) => (o.group ?? "") === g)
              .map((o) => (
                <SelectItem key={o.value} value={o.value} disabled={o.disabled}>
                  <span className="flex items-center gap-2">
                    {o.color && <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: o.color }} aria-hidden />}
                    {o.label}
                  </span>
                </SelectItem>
              ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
