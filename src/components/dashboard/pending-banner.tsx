import Link from "next/link";
import { Clock } from "lucide-react";
import { formatMoney } from "@/lib/format";

/** Explica por qué el resumen todavía no refleja algunos movimientos y lleva a resolverlo. */
export function PendingBanner({ count, expense, income, inbox }: { count: number; expense: string; income: string; inbox: number }) {
  if (!count && !inbox) return null;
  const parts = [Number(expense) > 0 && `egresos por ${formatMoney(expense)}`, Number(income) > 0 && `ingresos por ${formatMoney(income)}`].filter(Boolean);
  return (
    <div role="status" className="mb-6 flex flex-wrap items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
      <Clock className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1" data-sensitive>
        {count > 0 && (
          <p>
            <span className="font-medium">{count} movimiento(s) pendiente(s)</span>
            {parts.length > 0 && ` (${parts.join(" e ")})`} aún no cuentan en este resumen. Confírmalos cuando aparezcan en tu estado de cuenta.
          </p>
        )}
        {inbox > 0 && <p><span className="font-medium">{inbox} aviso(s) de tu banco</span> esperan revisión en la bandeja de correos.</p>}
      </div>
      <div className="flex shrink-0 gap-3">
        {count > 0 && <Link href="/transacciones?status=PENDING" className="font-medium text-foreground underline underline-offset-4">Revisar pendientes</Link>}
        {inbox > 0 && <Link href="/transacciones/correos" className="font-medium text-foreground underline underline-offset-4">Ir a la bandeja</Link>}
      </div>
    </div>
  );
}
