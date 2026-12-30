"use client";

import type { LucideIcon } from "lucide-react";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Tarjeta seleccionable (radio accesible): para preguntas con pocas opciones claras. */
export function ChoiceCard({
  selected,
  onSelect,
  title,
  description,
  icon: Icon,
  compact = false,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  description?: ReactNode;
  icon?: LucideIcon;
  compact?: boolean;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "relative flex w-full flex-col items-start gap-1 rounded-lg border bg-card text-left transition-[border-color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        compact ? "px-3 py-2.5" : "p-5",
        selected ? "border-primary ring-1 ring-primary" : "hover:border-foreground/25",
      )}
    >
      {selected && (
        <span className="absolute top-2.5 right-2.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground" aria-hidden>
          <Check className="size-3.5" />
        </span>
      )}
      {Icon && <Icon className={cn("mb-2 size-5", selected ? "text-primary" : "text-muted-foreground")} aria-hidden />}
      <span className={cn("pr-6 font-medium", compact ? "text-sm" : "text-[15px]")}>{title}</span>
      {description && <span className={cn("text-muted-foreground", compact ? "text-xs" : "text-sm")}>{description}</span>}
      {children}
    </button>
  );
}
