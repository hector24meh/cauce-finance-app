import type { Metadata } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { HealthScoreCard, ScoreFactors } from "@/components/analytics/health-score-card";
import { BarList } from "@/components/charts/bar-list";
import { Section } from "@/components/shared/kpi";
import { PageHeader } from "@/components/shared/page-header";
import { getUserContext } from "@/lib/auth/context";
import { linearRegression } from "@/lib/finance/analytics";
import { formatDate, formatMoney, formatMonthShort, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getAnalytics, getHealthScore } from "@/services/analytics-service";
import { type Decimal, sumBy } from "@/lib/money";

const loading = () => <Skeleton className="h-[300px] w-full rounded-lg" />;
const charts = () => import("@/components/analytics/analytics-charts");
const ScoreHistoryChart = dynamic(() => charts().then((m) => m.ScoreHistoryChart), { loading });
const TrendChart = dynamic(() => charts().then((m) => m.TrendChart), { loading });
const SavingsRateChart = dynamic(() => charts().then((m) => m.SavingsRateChart), { loading });
const SeasonalityChart = dynamic(() => charts().then((m) => m.SeasonalityChart), { loading });
const NetWorthProjectionChart = dynamic(() => charts().then((m) => m.NetWorthProjectionChart), { loading });

export const metadata: Metadata = { title: "Análisis financiero" };

const TREND = { up: { icon: ArrowUpRight, label: "al alza" }, down: { icon: ArrowDownRight, label: "a la baja" }, flat: { icon: ArrowRight, label: "estable" } } as const;

function Change({ current, previous, higherIsBetter }: { current: Decimal; previous: Decimal; higherIsBetter: boolean }) {
  const diff = current.minus(previous);
  const pct = previous.isZero() ? null : diff.dividedBy(previous.abs()).times(100);
  const good = diff.isZero() ? null : diff.greaterThan(0) === higherIsBetter;
  return <span className={cn("tabular", good === null ? "text-muted-foreground" : good ? "text-positive" : "text-negative")}>{formatMoney(diff, { signed: true })}{pct && ` (${formatPercent(pct, { signed: true })})`}</span>;
}

export default async function AnalyticsPage() {
  const { user, today } = await getUserContext();
  const [health, a] = await Promise.all([getHealthScore(user.id, today), getAnalytics(user.id, today)]);
  const last12 = a.months.slice(-12);
  const reg = linearRegression(last12.map((m) => Number(m.expense)));
  const trendLine = last12.map((_, i) => Math.round(reg.predict(i)));
  const subscriptions = a.recurring.filter((r) => r.isSubscription);
  const ExpenseTrend = TREND[a.expenseTrend.direction];

  return (
    <>
      <PageHeader title="Análisis financiero" description="Estadística descriptiva y reglas explicables sobre tus movimientos. Ningún cálculo depende de servicios externos de IA." />
      <div className="space-y-6">
        <Section
          title="Financial Health Score"
          description={health.basedOn ? `Calculado con los 6 meses cerrados hasta ${formatMonthShort(health.basedOn)}` : undefined}
          actions={<Link href="/configuracion?tab=score" className="text-xs font-medium text-primary hover:underline">Configurar pesos</Link>}
        >
          <HealthScoreCard result={health.current} />
          <div className="mt-6 border-t pt-6"><ScoreFactors result={health.current} /></div>
        </Section>
        {health.history.length > 1 && <ScoreHistoryChart history={health.history} />}

        <div className="grid gap-6 xl:grid-cols-2">
          <TrendChart months={last12} trendExpense={trendLine} />
          <Section title="Tendencias" description="Pendiente mensual de la regresión lineal (12 meses)">
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">Gasto</dt>
                <dd className="mt-1 flex items-center gap-1.5 font-medium"><ExpenseTrend.icon className="size-4" />{ExpenseTrend.label} <span className="text-sm text-muted-foreground tabular">({formatPercent(a.expenseTrend.monthlyChangePct, { signed: true })}/mes, R² {a.expenseTrend.r2.toFixed(2)})</span></dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Ingreso</dt>
                <dd className="mt-1 font-medium">{TREND[a.incomeTrend.direction].label} <span className="text-sm text-muted-foreground tabular">({formatPercent(a.incomeTrend.monthlyChangePct, { signed: true })}/mes)</span></dd>
              </div>
            </dl>
            {a.monthOverMonth && a.lastMonth && (
              <Table className="mt-5 text-xs">
                <TableHeader><TableRow className="hover:bg-transparent"><TableHead>{formatMonthShort(a.lastMonth)}</TableHead><TableHead className="text-right">Monto</TableHead><TableHead className="text-right">vs. mes ant.</TableHead><TableHead className="text-right">vs. año ant.</TableHead></TableRow></TableHeader>
                <TableBody>
                  {(["income", "expense", "balance"] as const).map((k) => (
                    <TableRow key={k}>
                      <TableCell>{k === "income" ? "Ingresos" : k === "expense" ? "Gastos" : "Balance"}</TableCell>
                      <TableCell className="text-right tabular">{formatMoney(a.monthOverMonth![k][0])}</TableCell>
                      <TableCell className="text-right"><Change current={a.monthOverMonth![k][0]} previous={a.monthOverMonth![k][1]} higherIsBetter={k !== "expense"} /></TableCell>
                      <TableCell className="text-right">{a.yearOverYear ? <Change current={a.yearOverYear[k][0]} previous={a.yearOverYear[k][1]} higherIsBetter={k !== "expense"} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <SavingsRateChart rates={a.savingsRates.slice(-12)} />
          {a.seasonality ? <SeasonalityChart index={a.seasonality} /> : <Section title="Estacionalidad"><p className="text-sm text-muted-foreground">Se necesitan al menos 12 meses de historial.</p></Section>}
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <Section title="Categorías con mayor crecimiento" description="Promedio de los últimos 3 meses vs. los 3 anteriores">
            {a.growth.length === 0 ? <p className="text-sm text-muted-foreground">Historial insuficiente.</p> : (
              <ul className="divide-y">
                {a.growth.slice(0, 6).map((g) => (
                  <li key={g.categoryId} className="flex items-center gap-3 py-2.5 text-sm">
                    <span className="size-2 rounded-full" style={{ backgroundColor: g.color }} />
                    <span className="flex-1">{g.name}</span>
                    <span className="text-xs text-muted-foreground tabular">{formatMoney(g.previousAverage)} → {formatMoney(g.recentAverage)}</span>
                    <span className={cn("w-16 text-right font-medium tabular", (g.changePct ?? 0) > 10 ? "text-negative" : (g.changePct ?? 0) < -10 ? "text-positive" : "")}>{g.changePct === null ? "nuevo" : formatPercent(g.changePct, { signed: true, digits: 0 })}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Concentración del gasto" description={`Último trimestre · HHI ${a.concentration.hhi.toFixed(0)} (${a.concentration.level === "low" ? "diversificado" : a.concentration.level === "moderate" ? "moderado" : "concentrado"}) · top 3 = ${a.concentration.top3Share.toFixed(0)} %`}>
            <BarList items={a.concentration.categories.map((c) => ({ key: c.id, label: c.name, value: c.total, valueLabel: formatMoney(c.total), dotColor: c.color }))} />
          </Section>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <Section title="Gastos recurrentes y suscripciones" description={`${a.recurring.length} patrones detectados · suscripciones ${formatMoney(sumBy(subscriptions, (r) => r.monthlyCost))}/mes`}>
            {a.recurring.length === 0 ? <p className="text-sm text-muted-foreground">No se detectaron cargos recurrentes.</p> : (
              <Table>
                <TableHeader><TableRow className="hover:bg-transparent"><TableHead>Cargo</TableHead><TableHead className="text-right">Al mes</TableHead><TableHead className="hidden text-right 2xl:table-cell">Próximo</TableHead></TableRow></TableHeader>
                <TableBody>
                  {a.recurring.map((r) => (
                    <TableRow key={r.key} title={r.reason}>
                      <TableCell className="whitespace-normal"><span className="font-medium">{r.label}</span> {r.isSubscription && <Badge variant="outline" className="ml-1">Suscripción</Badge>}<span className="block text-xs text-muted-foreground">{r.frequencyLabel} · {r.reason}</span></TableCell>
                      <TableCell className="text-right tabular">{formatMoney(r.monthlyCost)}</TableCell>
                      <TableCell className="hidden text-right text-muted-foreground tabular 2xl:table-cell">{formatDate(r.nextExpected)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>
          <Section title="Gastos atípicos" description="Z-score robusto (mediana y MAD) > 3.5 y al menos el doble de lo típico">
            {a.outliers.length === 0 ? <p className="text-sm text-muted-foreground">Sin gastos atípicos en los últimos 12 meses.</p> : (
              <ul className="divide-y">
                {a.outliers.map((o) => (
                  <li key={o.id} className="flex items-start gap-3 py-2.5 text-sm">
                    <div className="min-w-0 flex-1"><p className="truncate font-medium">{o.description}</p><p className="text-xs text-muted-foreground">{formatDate(o.date)} · {o.categoryName ?? "Sin categoría"} · {o.reason}</p></div>
                    <span className="font-medium tabular">{formatMoney(o.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <NetWorthProjectionChart history={a.months.slice(-12)} projection={a.nwProjection} />
          <Section title="Capacidad de endeudamiento" description="Nueva mensualidad que podrías asumir sin comprometer tu flujo">
            <p className="font-heading text-3xl font-semibold tabular">{formatMoney(a.capacity.monthly, { code: true })}</p>
            <p className="mt-1 text-sm text-muted-foreground">al mes, como máximo</p>
            <dl className="mt-5 space-y-2 text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">Ingreso regular promedio</dt><dd className="tabular">{formatMoney(a.capacity.avgIncome)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">Gasto promedio</dt><dd className="tabular">{formatMoney(a.capacity.avgExpense)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">Pagos de deuda actuales</dt><dd className="tabular">{formatMoney(a.capacity.currentDebtPayments)}{a.capacity.ratio && ` (${formatPercent(a.capacity.ratio, { digits: 0 })})`}</dd></div>
            </dl>
            <p className="mt-4 text-xs text-muted-foreground">Menor entre: 35 % del ingreso menos los pagos actuales, y el flujo libre (ingreso − gasto − capital pagado).</p>
          </Section>
        </div>
      </div>
    </>
  );
}
