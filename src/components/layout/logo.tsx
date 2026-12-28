import { cn } from "@/lib/utils";

/** Marca de Cauce: un trazo que fluye (el cauce por el que corre el dinero). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7 shrink-0", className)}>
      <rect width="32" height="32" rx="7" className="fill-primary" />
      <path
        d="M8 20c3.5 0 4.5-8 8-8s4.5 8 8 8"
        fill="none"
        className="stroke-primary-foreground"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="font-heading text-[17px] font-semibold tracking-tight">Cauce</span>
    </span>
  );
}
