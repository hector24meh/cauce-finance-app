import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import dynamic from "next/dynamic";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DeleteContributionButton } from "@/components/goals/contribution-row-actions";
import { ContributionDialog } from "@/components/goals/goal-dialogs";
import { Kpi, KpiStrip } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { GOAL_KIND_LABEL, GOAL_STATUS } from "@/config/labels";
import { getUserContext } from "@/lib/auth/context";
import { db } from "@/lib/db";
import { diffDays, endOfMonth, parseISODate, toISODate } from "@/lib/dates";
import { formatDate, formatMoney } from "@/lib/format";
import { Decimal, moneyToString, toDecimal } from "@/lib/money";
import { listGoalsWithProgress } from "@/services/goal-service";

const GoalChart = dynamic(() => import("@/components/goals/goal-chart").then((m) => m.GoalChart));

export const metadata: Metadata = { title: "Meta" };

export default async function GoalDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, today } = await getUserContext();
  const { id } = await params;
  const [goals, accounts] = await Promise.all([
    listGoalsWithProgress(user.id, today),
    db.account.findMany({ where: { userId: user.id, status: "ACTIVE", type: { not: "CREDIT_CARD" } }, select: { id: true, name: true, color: true } }),
  ]);
  const g = goals.find((x) => x.id === id);
  if (!g) notFound();
  const p = g.progress;
  const totalDays = Math.max(diffDays(g.startDate, g.targetDate), 1);
  const target = toDecimal(g.targetAmount);
  const series = g.series.map((s) => {
    const end = endOfMonth(parseISODate(`${s.month}-01`));
    const elapsed = Math.min(Math.max(diffDays(g.startDate, end), 0), totalDays);
    return { month: s.month, accumulated: moneyToString(s.accumulated), plan: moneyToString(target.times(elapsed).dividedBy(totalDays)) };
  });

  return (
    <>
      <Link href="/metas" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Metas</Link>
      <PageHeader
        title={g.name}
        description={`${GOAL_KIND_LABEL[g.kind]} · ${formatDate(g.startDate)} → ${formatDate(g.targetDate)}${g.account ? ` · ${g.account.name}` : ""}`}
        actions={g.status !== "ACHIEVED" && (
          <ContributionDialog goal={{ id: g.id, name: g.name, accountId: g.accountId, accountName: g.account?.name ?? null, requiredMonthly: p.requiredMonthly.toFixed(2) }} accounts={accounts} today={toISODate(today)} trigger={<Button>Aportar</Button>} />
        )}
      />
      <KpiStrip className="mb-6">
        <Kpi label="Acumulado" value={<Money value={moneyToString(g.accumulated)} />} hint={`${p.progressPct.toFixed(1)}% de ${formatMoney(g.targetAmount)}`} />
        <Kpi label="Faltante" value={<Money value={moneyToString(p.remaining)} />} hint={`${p.monthsRemaining} meses restantes`} />
        <Kpi label="Ahorro mensual necesario" value={<Money value={moneyToString(p.requiredMonthly)} />} hint={`Planeado: ${formatMoney(g.monthlyContribution)} · real: ${g.averageMonthly ? formatMoney(g.averageMonthly) : "—"}`} formula="Faltante / meses restantes" />
        <Kpi label="Desviación vs. plan" value={<Money value={moneyToString(p.deviation)} signed tone="auto" />} hint={`${GOAL_STATUS[p.status].label} · estimada: ${p.estimatedCompletion ? formatDate(p.estimatedCompletion) : "sin ritmo"}`} formula="Acumulado − monto esperado a hoy según plan lineal" />
      </KpiStrip>
      <div className="mb-6"><GoalChart series={series} color={g.color} /></div>
      <section className="overflow-hidden rounded-lg border bg-card">
        <header className="border-b px-5 py-3.5"><h2 className="text-[14px] font-semibold">Historial de aportaciones</h2></header>
        {g.contributions.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">Aún no hay aportaciones.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent"><TableHead className="pl-5">Fecha</TableHead><TableHead>Tipo</TableHead><TableHead>Notas</TableHead><TableHead className="text-right">Monto</TableHead><TableHead className="w-12" /></TableRow>
            </TableHeader>
            <TableBody>
              {[...g.contributions].reverse().map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="pl-5 tabular">{formatDate(c.date)}</TableCell>
                  <TableCell className="text-muted-foreground">{c.transactionId ? "Transferencia" : new Decimal(c.amount.toString()).isNegative() ? "Retiro" : "Asignación"}</TableCell>
                  <TableCell className="max-w-[260px] truncate text-muted-foreground">{c.notes ?? "—"}</TableCell>
                  <TableCell className="text-right"><Money value={moneyToString(c.amount)} signed tone="auto" /></TableCell>
                  <TableCell className="pr-3"><DeleteContributionButton id={c.id} linked={!!c.transactionId} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </section>
    </>
  );
}
