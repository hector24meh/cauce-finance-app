import type { Metadata } from "next";
import Link from "next/link";
import { Flag, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContributionDialog, DeleteGoalButton, GoalFormDialog } from "@/components/goals/goal-dialogs";
import { GoalProgressBar } from "@/components/goals/goal-progress-bar";
import { EmptyState } from "@/components/shared/empty-state";
import { Kpi, KpiStrip } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { GOAL_KIND_LABEL, GOAL_STATUS, PRIORITY_LABEL } from "@/config/labels";
import { getUserContext } from "@/lib/auth/context";
import { db } from "@/lib/db";
import { addMonths, toISODate } from "@/lib/dates";
import { formatDate, formatMoney } from "@/lib/format";
import { moneyToString, percentOf, sumBy } from "@/lib/money";
import { cn } from "@/lib/utils";
import { goalDates, listGoalsWithProgress } from "@/services/goal-service";

export const metadata: Metadata = { title: "Metas de ahorro" };


export default async function GoalsPage() {
  const { user, today } = await getUserContext();
  const [goals, accounts] = await Promise.all([
    listGoalsWithProgress(user.id, today),
    db.account.findMany({ where: { userId: user.id, status: "ACTIVE", type: { not: "CREDIT_CARD" } }, select: { id: true, name: true, color: true }, orderBy: { name: "asc" } }),
  ]);
  const active = goals.filter((g) => g.status !== "ACHIEVED");
  const todayISO = toISODate(today);
  const newGoal = {
    name: "",
    kind: "OTHER" as const,
    targetAmount: "",
    startDate: todayISO,
    targetDate: toISODate(addMonths(today, 12)),
    priority: "MEDIUM" as const,
    monthlyContribution: "",
    accountId: null,
    color: "#1F6F5C",
    status: "ACTIVE" as const,
  };
  const target = sumBy(active, (g) => g.targetAmount);
  const accumulated = sumBy(active, (g) => g.accumulated);
  const required = sumBy(active, (g) => g.progress.requiredMonthly);
  const planned = sumBy(active, (g) => g.monthlyContribution);

  return (
    <>
      <PageHeader
        title="Metas de ahorro"
        description="La marca vertical indica cuánto deberías llevar hoy según el plan; la diferencia es tu desviación."
        actions={<GoalFormDialog title="Nueva meta" initial={newGoal} accounts={accounts} trigger={<Button><Plus /> Nueva meta</Button>} />}
      />
      {goals.length === 0 ? (
        <EmptyState icon={Flag} title="Sin metas todavía" description="Define objetivos como un fondo de emergencia, el enganche de tu casa o un viaje." action={<GoalFormDialog title="Nueva meta" initial={newGoal} accounts={accounts} trigger={<Button><Plus /> Crear meta</Button>} />} />
      ) : (
        <div className="space-y-6">
          <KpiStrip>
            <Kpi label="Acumulado en metas activas" value={<Money value={moneyToString(accumulated)} />} hint={`de ${formatMoney(target)}`} />
            <Kpi label="Avance global" value={`${(percentOf(accumulated, target) ?? accumulated).toFixed(1)}%`} />
            <Kpi label="Ahorro mensual necesario" value={<Money value={moneyToString(required)} />} hint="Para cumplir todas a tiempo" formula="Σ (faltante / meses restantes) de cada meta activa" />
            <Kpi label="Aportación planeada" value={<Money value={moneyToString(planned)} />} hint={required.greaterThan(planned) ? `Faltan ${formatMoney(required.minus(planned))} al mes` : "Cubre lo necesario"} favorable={!required.greaterThan(planned)} />
          </KpiStrip>

          <ul className="divide-y overflow-hidden rounded-lg border bg-card">
            {goals.map((g) => {
              const p = g.progress;
              const s = GOAL_STATUS[p.status];
              const expectedPct = Number((percentOf(p.expectedToDate, g.targetAmount) ?? 0).toString());
              return (
                <li key={g.id} className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_auto] lg:items-center lg:gap-8">
                  <div className="min-w-0">
                    <Link href={`/metas/${g.id}`} className="flex items-center gap-2 font-medium hover:underline">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: g.color }} aria-hidden />
                      <span className="truncate">{g.name}</span>
                    </Link>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      {GOAL_KIND_LABEL[g.kind]} · Prioridad {PRIORITY_LABEL[g.priority].toLowerCase()}
                      {g.account && ` · ${g.account.name}`}
                      {g.status === "PAUSED" && <Badge variant="outline">En pausa</Badge>}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between gap-3 text-sm tabular">
                      <span><span className="font-semibold">{formatMoney(g.accumulated)}</span> <span className="text-muted-foreground">de {formatMoney(g.targetAmount)}</span></span>
                      <span className="font-medium">{p.progressPct.toFixed(0)}%</span>
                    </div>
                    <GoalProgressBar progressPct={Number(p.progressPct.toFixed(1))} expectedPct={expectedPct} color={g.color} />
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                      <div><dt className="text-muted-foreground">Faltante</dt><dd className="tabular">{formatMoney(p.remaining)}</dd></div>
                      <div><dt className="text-muted-foreground">Necesario/mes</dt><dd className="tabular">{formatMoney(p.requiredMonthly)}</dd></div>
                      <div><dt className="text-muted-foreground">Fecha estimada</dt><dd className="tabular">{p.estimatedCompletion ? formatDate(p.estimatedCompletion) : "Sin ritmo"}</dd></div>
                      <div><dt className="text-muted-foreground">Vs. plan</dt><dd className={cn("tabular", p.deviation.isNegative() ? "text-negative" : "text-positive")}>{formatMoney(p.deviation, { signed: true })}</dd></div>
                    </dl>
                  </div>
                  <div className="flex items-center gap-2 lg:justify-end">
                    <span className={cn("mr-1 text-xs font-medium", s.className)}>{s.label}</span>
                    {g.status !== "ACHIEVED" && (
                      <ContributionDialog
                        goal={{ id: g.id, name: g.name, accountId: g.accountId, accountName: g.account?.name ?? null, requiredMonthly: p.requiredMonthly.toFixed(2) }}
                        accounts={accounts}
                        today={todayISO}
                        trigger={<Button size="sm">Aportar</Button>}
                      />
                    )}
                    <GoalFormDialog
                      title="Editar meta"
                      goalId={g.id}
                      accounts={accounts}
                      initial={{ name: g.name, kind: g.kind, targetAmount: g.targetAmount.toFixed(2), ...goalDates(g), priority: g.priority, monthlyContribution: g.monthlyContribution.toFixed(2), accountId: g.accountId, color: g.color, status: g.status }}
                      trigger={<Button size="icon-sm" variant="ghost" aria-label={`Editar ${g.name}`}><Pencil /></Button>}
                    />
                    <DeleteGoalButton goalId={g.id} name={g.name} trigger={<Button size="icon-sm" variant="ghost" aria-label={`Eliminar ${g.name}`}><Trash2 /></Button>} />
                    <Button asChild size="icon-sm" variant="ghost" aria-label={`Detalle de ${g.name}`}><Link href={`/metas/${g.id}`}><MoreHorizontal /></Link></Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}
