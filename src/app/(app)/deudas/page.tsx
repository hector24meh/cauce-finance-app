import type { Metadata } from "next";
import Link from "next/link";
import { Landmark, Pencil, Plus, ScanLine, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DebtFormDialog, DebtPaymentDialog, DeleteDebtButton } from "@/components/debts/debt-dialogs";
import dynamic from "next/dynamic";
import { EmptyState } from "@/components/shared/empty-state";
import { Kpi, KpiStrip, Section } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { DEBT_KIND_LABEL, PAYMENT_FREQUENCY_LABEL } from "@/config/labels";
import { getUserContext } from "@/lib/auth/context";
import { db } from "@/lib/db";
import { addMonths, toISODate } from "@/lib/dates";
import { formatDate, formatMoney, formatPercent } from "@/lib/format";
import { moneyToString, sumBy } from "@/lib/money";
import { listCreditCards } from "@/services/credit-card-service";
import { debtFormValues, listDebts } from "@/services/debt-service";
import type { DebtInput } from "@/schemas/debt";

const StrategyComparison = dynamic(() => import("@/components/debts/debt-simulators").then((m) => m.StrategyComparison));

export const metadata: Metadata = { title: "Deudas y préstamos" };

export default async function DebtsPage() {
  const { user, today } = await getUserContext();
  const [debts, cards, accounts] = await Promise.all([
    listDebts(user.id, today),
    listCreditCards(user.id, today),
    db.account.findMany({ where: { userId: user.id, status: "ACTIVE", type: { not: "CREDIT_CARD" } }, select: { id: true, name: true, color: true }, orderBy: { name: "asc" } }),
  ]);
  const todayISO = toISODate(today);
  const active = debts.filter((d) => d.status === "ACTIVE");
  const blank: DebtInput = {
    name: "", kind: "PERSONAL", lender: null, originalAmount: "", annualInterestRate: "", termPeriods: 12, frequency: "MONTHLY",
    startDate: todayISO, firstPaymentDate: toISODate(addMonths(today, 1)), paymentAmount: null, paymentAccountId: accounts[0]?.id ?? null, notes: null,
  };
  const strategyDebts = [
    ...active.map((d) => ({ id: d.id, name: d.name, balance: d.outstanding.toFixed(2), annualRatePct: d.annualInterestRate.toFixed(4), minimumPayment: d.frequency === "MONTHLY" ? d.paymentAmount.toFixed(2) : d.paymentAmount.times(d.frequency === "WEEKLY" ? 52 : 26).dividedBy(12).toFixed(2) })),
    ...cards.filter((c) => c.revolving.greaterThan(0)).map((c) => ({ id: c.id, name: c.name, balance: c.revolving.toFixed(2), annualRatePct: c.annualInterestRate.toFixed(4), minimumPayment: (c.latestStatement?.minimumPayment ?? c.revolving.times("0.05")).toFixed(2) })),
  ];
  const monthlyService = sumBy(strategyDebts, (d) => d.minimumPayment);

  return (
    <>
      <PageHeader
        title="Deudas y préstamos"
        description="Cada abono separa capital (reduce el pasivo) e intereses (gasto). Los simuladores usan el mismo motor de amortización."
        actions={
          <>
            <Button asChild variant="outline"><Link href="/transacciones/importar#documento"><ScanLine /> Escanear contrato</Link></Button>
            <DebtFormDialog title="Nueva deuda" initial={blank} accounts={accounts} trigger={<Button><Plus /> Nueva deuda</Button>} />
          </>
        }
      />
      {debts.length === 0 ? (
        <EmptyState icon={Landmark} title="Sin deudas registradas" description="Registra créditos automotrices, hipotecarios, personales o deudas con terceros." action={<DebtFormDialog title="Nueva deuda" initial={blank} accounts={accounts} trigger={<Button><Plus /> Registrar deuda</Button>} />} />
      ) : (
        <div className="space-y-6">
          <KpiStrip>
            <Kpi label="Saldo pendiente total" value={<Money value={moneyToString(sumBy(active, (d) => d.outstanding))} />} hint={`${active.length} activa(s)`} />
            <Kpi label="Pagos periódicos" value={<Money value={moneyToString(sumBy(active, (d) => d.paymentAmount))} />} hint="Suma de mensualidades pactadas" />
            <Kpi label="Intereses pagados" value={<Money value={moneyToString(sumBy(debts, (d) => d.interestPaid))} />} hint="Histórico registrado" />
            <Kpi label="Intereses por pagar" value={<Money value={moneyToString(sumBy(active, (d) => d.projectedInterest))} />} hint="Según calendario vigente" />
          </KpiStrip>

          <ul className="divide-y overflow-hidden rounded-lg border bg-card">
            {debts.map((d) => (
              <li key={d.id} className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_auto] lg:items-center lg:gap-8">
                <div className="min-w-0">
                  <Link href={`/deudas/${d.id}`} className="font-medium hover:underline">{d.name}</Link>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {DEBT_KIND_LABEL[d.kind]}{d.lender && ` · ${d.lender}`} · {d.annualInterestRate.toFixed(2)} % · {PAYMENT_FREQUENCY_LABEL[d.frequency].toLowerCase()}
                    {d.status === "PAID_OFF" && <Badge variant="outline" className="text-positive">Liquidada</Badge>}
                    {d.overdue && <Badge variant="outline" className="text-negative">Pago atrasado</Badge>}
                  </p>
                </div>
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between text-sm tabular">
                    <span><span className="font-semibold">{formatMoney(d.outstanding)}</span> <span className="text-muted-foreground">pendiente de {formatMoney(d.originalAmount)}</span></span>
                    <span className="font-medium">{formatPercent(d.paidPct, { digits: 0 })} pagado</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-valuenow={Number(d.paidPct.toFixed(0))} aria-valuemin={0} aria-valuemax={100} aria-label={`${d.name}: ${d.paidPct.toFixed(0)} % pagado`}>
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(Number(d.paidPct.toFixed(1)), 100)}%` }} />
                  </div>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                    <div><dt className="text-muted-foreground">Pago periódico</dt><dd className="tabular">{formatMoney(d.paymentAmount)}</dd></div>
                    <div><dt className="text-muted-foreground">Próximo pago</dt><dd className="tabular">{d.nextPaymentDate ? formatDate(d.nextPaymentDate) : "—"}</dd></div>
                    <div><dt className="text-muted-foreground">Liquidación</dt><dd className="tabular">{d.projectedPayoff ? formatDate(d.projectedPayoff) : "—"}</dd></div>
                    <div><dt className="text-muted-foreground">Interés restante</dt><dd className="tabular">{formatMoney(d.projectedInterest)}</dd></div>
                  </dl>
                </div>
                <div className="flex items-center gap-1 lg:justify-end">
                  {d.status === "ACTIVE" && accounts.length > 0 && (
                    <DebtPaymentDialog debt={{ id: d.id, name: d.name, paymentAmount: d.paymentAmount.toFixed(2), paymentAccountId: d.paymentAccountId }} accounts={accounts} today={todayISO} trigger={<Button size="sm">Registrar pago</Button>} />
                  )}
                  <DebtFormDialog title="Editar deuda" debtId={d.id} initial={debtFormValues(d)} accounts={accounts} trigger={<Button size="icon-sm" variant="ghost" aria-label={`Editar ${d.name}`}><Pencil /></Button>} />
                  <DeleteDebtButton debtId={d.id} name={d.name} trigger={<Button size="icon-sm" variant="ghost" aria-label={`Eliminar ${d.name}`}><Trash2 /></Button>} />
                </div>
              </li>
            ))}
          </ul>

          {strategyDebts.length > 0 && (
            <Section title="Estrategias de liquidación" description="Compara bola de nieve y avalancha con tus préstamos activos y el saldo revolvente de tus tarjetas.">
              <StrategyComparison debts={strategyDebts} suggestedBudget={monthlyService.plus(2000).toFixed(2)} />
            </Section>
          )}
        </div>
      )}
    </>
  );
}
