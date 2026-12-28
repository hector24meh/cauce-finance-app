import { formatMoney, type MoneyFormatOptions } from "@/lib/format";
import { cn } from "@/lib/utils";

interface MoneyProps extends MoneyFormatOptions {
  value: string;
  /** "auto": verde si > 0, rojo si < 0. "negative": siempre rojo si ≠ 0. */
  tone?: "none" | "auto" | "negative" | "muted";
  className?: string;
}

/** Monto formateado de forma centralizada, con cifras tabulares. Recibe string (Decimal serializado). */
export function Money({ value, tone = "none", className, ...options }: MoneyProps) {
  const n = Number(value);
  const toneClass =
    tone === "auto"
      ? n > 0
        ? "text-positive"
        : n < 0
          ? "text-negative"
          : ""
      : tone === "negative" && n !== 0
        ? "text-negative"
        : tone === "muted"
          ? "text-muted-foreground"
          : "";
  return <span className={cn("tabular whitespace-nowrap", toneClass, className)}>{formatMoney(value, options)}</span>;
}
