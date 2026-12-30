import Link from "next/link";
import { AlertTriangle, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CircleCheck, CreditCard, Info, Landmark, PiggyBank, Repeat } from "lucide-react";
import { Money } from "@/components/shared/money";
import { Section } from "@/components/shared/kpi";
import { parseISODate } from "@/lib/dates";
import { formatDate, formatMoney, formatShortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Insight } from "@/services/insights-service";
import type { Commitment, SpendingPower } from "@/services/spending-service";
import type { recentActivity } from "@/services/dashboard-service";

const WEEKDAY = new Intl.DateTimeFormat("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

function dayLabel(n: number) {
  return n === 1 ? "1 día" : `${n} días`;
}

/**
 * Respuesta principal del inicio: cuánto se puede gastar por día hasta la próxima nómina,
 * con la cuenta que lo explica (disponible − comprometido = libre).
 */
export function SpendingHero({ power }: { power: SpendingPower }) {
  const free = Number(power.free);
  const negative = free < 0;
  const next = parseISODate(power.cycle.nextPayday);
  const isPayroll = power.cycle.source !== "month_end";
  const progress = Math.min(100, Math.round((power.cycle.elapsedDays / power.cycle.lengthDays) * 100));

  return (
    <section aria-labelledby="hero-title" data-tour="inicio-hero" className="overflow-hidden rounded-xl border bg-card">
      <div className="grid gap-0 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex flex-col justify-between gap-6 p-6 sm:p-7">
          <div>
            <p id="hero-title" className="text-sm text-muted-foreground">
              {isPayroll ? "Hasta tu próxima nómina" : "Hasta fin de mes"} · <span className="text-foreground">{WEEKDAY.format(next)}</span>
            </p>
            <p className="mt-1 text-xs text-muted-foreground" data-sensitive>
              {power.cycle.daysLeft === 1 ? "Es mañana" : `Faltan ${dayLabel(power.cycle.daysLeft)}`}
              {power.cycle.frequencyLabel && ` · nómina ${power.cycle.frequencyLabel}`}
              {power.cycle.expectedAmount && ` de ${formatMoney(power.cycle.expectedAmount)}`}
            </p>
          </div>

          <div>
            <p className="text-[13px] font-medium text-muted-foreground">Libre para gastar</p>
            <p className={cn("mt-1 font-heading text-[44px] leading-none font-semibold tracking-tight sm:text-[56px]", negative && "text-negative")}>
              <Money value={power.free} />
            </p>
            <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              {power.cycle.daysLeft > 1 && !negative && (
                <span className="inline-flex items-baseline gap-1.5 rounded-md bg-secondary px-2.5 py-1">
                  <span className="font-semibold"><Money value={power.perDay} /></span>
                  <span className="text-muted-foreground">al día</span>
                </span>
              )}
              <span className="text-muted-foreground" data-sensitive>
                {negative ? (
                  <>Tus pagos superan tu saldo por <span className="font-medium text-negative">{formatMoney(Math.abs(free).toFixed(2))}</span>.</>
                ) : power.cycle.daysLeft === 1 ? (
                  "Es tu último día antes de recibir tu pago."
                ) : (
                  `para que te alcance los próximos ${dayLabel(power.cycle.daysLeft)}.`
                )}
              </span>
            </p>
          </div>

          <div>
            <div className="flex items-baseline justify-between text-xs text-muted-foreground">
              <span>Día {power.cycle.elapsedDays} de {power.cycle.lengthDays} del ciclo</span>
              <span>Gastado en el ciclo <span className="font-medium text-foreground tabular">{formatMoney(power.cycleSpent)}</span></span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label="Avance del ciclo de pago" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} />
            </div>
          </div>
        </div>

        <div className="border-t bg-subtle/60 p-6 sm:p-7 lg:border-t-0 lg:border-l">
          <dl className="space-y-3 text-sm">
            <div className="flex items-baseline justify-between gap-4">
              <dt>
                Dinero en tus cuentas
                {Number(power.pendingNet) !== 0 && <span className="block text-xs text-muted-foreground" data-sensitive>Incluye pendientes por {formatMoney(power.pendingNet, { signed: true })}</span>}
                {Number(power.unconfirmedIncome) > 0 && <span className="block text-xs text-muted-foreground" data-sensitive>Sin contar {formatMoney(power.unconfirmedIncome)} de ingresos por confirmar</span>}
              </dt>
              <dd className="font-medium"><Money value={power.available} /></dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt>
                Pagos antes de tu nómina
                <span className="block text-xs text-muted-foreground">{power.commitments.length ? `${power.commitments.length} pago(s) programado(s)` : "Sin pagos programados"}</span>
              </dt>
              <dd className="font-medium text-muted-foreground"><Money value={`-${power.committed}`} /></dd>
            </div>
            <div className="flex items-baseline justify-between gap-4 border-t pt-3">
              <dt className="font-medium">Libre para gastar</dt>
              <dd className={cn("font-heading text-lg font-semibold", negative && "text-negative")}><Money value={power.free} /></dd>
            </div>
          </dl>

          {power.projectedAtPayday && (
            <p className="mt-4 rounded-md border bg-card px-3 py-2 text-xs text-muted-foreground" data-sensitive>
              A tu ritmo actual llegarías a tu {isPayroll ? "nómina" : "fin de mes"} con{" "}
              <Money value={power.projectedAtPayday} tone={Number(power.projectedAtPayday) < 0 ? "negative" : "none"} className="font-medium text-foreground" />.
            </p>
          )}

          <div className="mt-5 grid grid-cols-2 gap-3 border-t pt-4 text-xs">
            <Link href="/metas" className="group rounded-md hover:opacity-80">
              <span className="flex items-center gap-1.5 text-muted-foreground"><PiggyBank className="size-3.5" aria-hidden /> Apartado en ahorro</span>
              <span className="mt-0.5 block text-sm font-medium"><Money value={power.reserved} /></span>
            </Link>
            <Link href="/tarjetas" className="group rounded-md hover:opacity-80">
              <span className="flex items-center gap-1.5 text-muted-foreground"><CreditCard className="size-3.5" aria-hidden /> Crédito disponible</span>
              <span className="mt-0.5 block text-sm font-medium"><Money value={power.creditAvailable} /></span>
            </Link>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            El ahorro y el crédito no se cuentan como dinero para gastar.
            {power.cycle.source === "month_end" && (
              <> No detectamos tu nómina: <Link href="/transacciones/recurrentes" className="text-foreground underline underline-offset-2">regístrala como ingreso recurrente</Link> para calcular tu ciclo real.</>
            )}
            {power.cycle.source === "history" && " La fecha de tu nómina se estimó con tus depósitos recientes."}
          </p>
        </div>
      </div>
    </section>
  );
}

const TONE = {
  critical: { icon: AlertTriangle, className: "text-negative", bar: "bg-negative" },
  warning: { icon: AlertTriangle, className: "text-warning", bar: "bg-warning" },
  info: { icon: Info, className: "text-muted-foreground", bar: "bg-border" },
  positive: { icon: CircleCheck, className: "text-positive", bar: "bg-positive" },
} as const;

export function InsightList({ insights }: { insights: Insight[] }) {
  if (!insights.length) return null;
  return (
    <section aria-label="Avisos para ti" className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2 sm:[&>*:last-child:nth-child(odd)]:col-span-2">
      {insights.map((i) => {
        const t = TONE[i.tone];
        return (
          <div key={i.key} className="relative flex items-start gap-3 bg-card px-4 py-3.5 text-sm">
            <span className={cn("absolute inset-y-0 left-0 w-0.5", t.bar)} aria-hidden />
            <t.icon className={cn("mt-0.5 size-4 shrink-0", t.className)} aria-hidden />
            <p className="min-w-0 flex-1 leading-snug" data-sensitive>{i.text}</p>
            {i.href && (
              <Link href={i.href} className="shrink-0 text-xs font-medium text-primary hover:underline">
                {i.action ?? "Ver"}
              </Link>
            )}
          </div>
        );
      })}
    </section>
  );
}

const KIND_ICON = { card: CreditCard, loan: Landmark, recurring: Repeat } as const;

function CommitmentRow({ c, today }: { c: Commitment; today: string }) {
  const Icon = KIND_ICON[c.kind];
  const overdue = c.date < today;
  return (
    <li>
      <Link href={c.href} className="flex items-center gap-3 py-2.5 hover:opacity-80">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary"><Icon className="size-4 text-muted-foreground" aria-hidden /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{c.title}</span>
          <span className={cn("block truncate text-xs", overdue ? "text-negative" : "text-muted-foreground")}>
            {overdue ? "Vencido · " : c.date === today ? "Hoy · " : ""}{formatDate(c.date)} · {c.detail}
          </span>
        </span>
        <span className="shrink-0 text-sm font-medium tabular"><Money value={c.amount} /></span>
      </Link>
    </li>
  );
}

/** Próximos pagos, separados en "antes de tu nómina" (afectan lo que puedes gastar) y después. */
export function UpcomingPayments({ before, after, today, nextPayday }: { before: Commitment[]; after: Commitment[]; today: string; nextPayday: string }) {
  return (
    <Section title="Próximos pagos" description="Siguientes 30 días" actions={<Link href="/transacciones/recurrentes" className="text-xs font-medium text-primary hover:underline">Programar</Link>}>
      {before.length === 0 && after.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">Sin pagos programados. Agrega tus gastos fijos (renta, servicios, suscripciones) como recurrentes para verlos aquí.</p>
      ) : (
        <div className="space-y-4">
          {before.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground">Antes de tu nómina ({formatShortDate(nextPayday)})</p>
              <ul className="divide-y">{before.slice(0, 6).map((c) => <CommitmentRow key={c.key} c={c} today={today} />)}</ul>
            </div>
          )}
          {after.length > 0 && (
            <div>
              <p className="text-xs font-medium text-muted-foreground">Después</p>
              <ul className="divide-y">{after.slice(0, before.length ? 3 : 6).map((c) => <CommitmentRow key={c.key} c={c} today={today} />)}</ul>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}

type Activity = Awaited<ReturnType<typeof recentActivity>>[number];

function signFor(type: Activity["type"]) {
  return type === "INCOME" || type === "REFUND" ? 1 : type === "EXPENSE" || type === "DEBT_PAYMENT" ? -1 : 0;
}

export function RecentActivity({ rows }: { rows: Activity[] }) {
  return (
    <Section title="Movimientos recientes" actions={<Link href="/transacciones" className="text-xs font-medium text-primary hover:underline">Ver todos</Link>}>
      {rows.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">Aún no registras movimientos.</p>
      ) : (
        <ul className="-my-2 divide-y">
          {rows.map((r) => {
            const sign = signFor(r.type);
            const Icon = sign > 0 ? ArrowDownLeft : sign < 0 ? ArrowUpRight : ArrowLeftRight;
            return (
              <li key={r.id} className="flex items-center gap-3 py-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary">
                  <Icon className={cn("size-4", sign > 0 ? "text-positive" : "text-muted-foreground")} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.description}</span>
                  <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                    {r.category && <span className="size-1.5 shrink-0 rounded-full" style={{ background: r.category.color }} aria-hidden />}
                    {formatShortDate(r.date)} · {r.category?.name ?? (r.destinationAccount ? `${r.account.name} → ${r.destinationAccount.name}` : r.account.name)}
                    {r.status === "PENDING" && " · Pendiente"}
                  </span>
                </span>
                <Money value={sign < 0 ? `-${r.amount}` : r.amount} tone={sign > 0 ? "auto" : "none"} signed={sign !== 0} className="shrink-0 text-sm font-medium" />
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
