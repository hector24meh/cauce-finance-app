import type { Metadata } from "next";
import Link from "next/link";
import dynamic from "next/dynamic";
import { AlertTriangle, CheckCircle2, CircleAlert, Clock, CreditCard, Plus, History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AccountFormDialog } from "@/components/accounts/account-form-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Kpi, KpiStrip } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { QuickTransactionButton } from "@/components/transactions/quick-transaction-button";
import { getUserContext } from "@/lib/auth/context";
import { addMonths, diffDays, monthKeysBetween, startOfMonth, toISODate } from "@/lib/dates";
import { formatDate, formatMoney, formatPercent } from "@/lib/format";
import { moneyToString, sumBy, ZERO } from "@/lib/money";
import { cn } from "@/lib/utils";
import { futureInstallmentsByMonth, listCreditCards, type StatementStatus } from "@/services/credit-card-service";
import { futureLoanPaymentsByMonth } from "@/services/obligations-service";
import { getTransactionFormOptions } from "@/services/form-options-service";

const ObligationsChart = dynamic(() => import("@/components/cards/obligations-chart").then((m) => m.ObligationsChart));

export const metadata: Metadata = { title: "Tarjetas de crédito" };

const STATUS: Record<StatementStatus, { label: string; icon: typeof CheckCircle2; className: string }> = {
  paid: { label: "Pagado sin intereses", icon: CheckCircle2, className: "text-positive" },
  minimum: { label: "Pago parcial: genera intereses", icon: AlertTriangle, className: "text-warning" },
  pending: { label: "Pendiente", icon: Clock, className: "text-muted-foreground" },
  overdue: { label: "Vencido", icon: CircleAlert, className: "text-negative" },
  no_balance: { label: "Sin saldo", icon: CheckCircle2, className: "text-muted-foreground" },
  historical: { label: "Histórico (antes de usar Cauce)", icon: History, className: "text-muted-foreground" },
};

export default async function CardsPage() {
  const { user, today } = await getUserContext();
  const [cards, options, loans] = await Promise.all([listCreditCards(user.id, today), getTransactionFormOptions(user.id), futureLoanPaymentsByMonth(user.id, today)]);
  const todayISO = toISODate(today);
  const msiByMonth = futureInstallmentsByMonth(cards, today);
  const months = monthKeysBetween(startOfMonth(addMonths(today, 0)), addMonths(startOfMonth(today), 11));
  const obligations = months.map((m) => ({ month: m, installments: moneyToString(msiByMonth.get(m) ?? ZERO), loans: moneyToString(loans.get(m) ?? ZERO) }));
  const totalDebt = sumBy(cards, (c) => c.debt);
  const totalLimit = sumBy(cards, (c) => c.creditLimit);
  const defaultSource = options.accounts.find((a) => a.type === "CHECKING" && a.status === "ACTIVE")?.id;

  return (
    <>
      <PageHeader
        title="Tarjetas de crédito"
        description="Una compra con tarjeta es un gasto; su pago es una transferencia que liquida el pasivo. Así nunca se cuenta dos veces."
        actions={<AccountFormDialog today={todayISO} trigger={<Button><Plus /> Nueva tarjeta</Button>} />}
      />
      {cards.length === 0 ? (
        <EmptyState icon={CreditCard} title="Sin tarjetas registradas" description="Agrega una cuenta de tipo tarjeta de crédito con su límite, día de corte y tasa." action={<AccountFormDialog today={todayISO} trigger={<Button><Plus /> Agregar tarjeta</Button>} />} />
      ) : (
        <div className="space-y-8">
          <KpiStrip>
            <Kpi label="Deuda total en tarjetas" value={<Money value={moneyToString(totalDebt)} />} />
            <Kpi label="Límite total" value={<Money value={moneyToString(totalLimit)} />} />
            <Kpi label="Utilización global" value={formatPercent(totalLimit.isZero() ? null : totalDebt.dividedBy(totalLimit).times(100))} hint="Recomendado: menos de 30 %" favorable={totalLimit.isZero() ? null : totalDebt.dividedBy(totalLimit).times(100).lte(30)} formula="Saldo utilizado / límite de crédito × 100" />
            <Kpi label="MSI por facturar" value={<Money value={moneyToString(sumBy(cards, (c) => c.unbilledMSI))} />} hint="Mensualidades futuras ya comprometidas" />
          </KpiStrip>

          {cards.map((card) => {
            const s = card.latestStatement;
            const st = s ? STATUS[s.status] : null;
            const daysToDue = s ? diffDays(today, s.dueDate) : null;
            return (
              <section key={card.id} className="overflow-hidden rounded-lg border bg-card" aria-labelledby={`card-${card.id}`}>
                <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
                  <div className="flex items-center gap-3">
                    <span className="size-3 rounded-full" style={{ backgroundColor: card.color }} aria-hidden />
                    <div>
                      <h2 id={`card-${card.id}`} className="font-semibold"><Link href={`/cuentas/${card.accountId}`} className="hover:underline">{card.name}</Link></h2>
                      <p className="text-xs text-muted-foreground">
                        {card.institution ?? "Tarjeta"}{card.lastFour ? ` · terminación ${card.lastFour}` : ""} · corte día {card.statementDay} · tasa {card.annualInterestRate.toFixed(2)} % anual
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <QuickTransactionButton label="Registrar compra" options={options} today={todayISO} initial={{ type: "EXPENSE", accountId: card.accountId, paymentMethod: "CREDIT_CARD" }} />
                    <QuickTransactionButton
                      label="Registrar pago"
                      variant="default"
                      options={options}
                      today={todayISO}
                      initial={{ type: "CARD_PAYMENT", accountId: defaultSource, destinationAccountId: card.accountId, paymentMethod: "TRANSFER", description: `Pago ${card.name}`, amount: s && s.remainingNoInterest.greaterThan(0) ? s.remainingNoInterest.toFixed(2) : "" }}
                    />
                  </div>
                </header>

                <div className="grid grid-cols-2 gap-px bg-border lg:grid-cols-5 [&>*]:bg-card">
                  <Kpi label="Saldo utilizado" value={<Money value={moneyToString(card.debt)} />} hint={`Disponible ${formatMoney(card.available)}`} />
                  <Kpi label="Utilización" value={formatPercent(card.utilization)} hint={`de ${formatMoney(card.creditLimit)}`} favorable={card.utilization ? card.utilization.lte(30) : null} />
                  <Kpi label="Pago para no generar intereses" value={<Money value={moneyToString(s?.remainingNoInterest ?? ZERO)} />} hint={s ? `Estado al ${formatDate(s.periodEnd)}: ${formatMoney(s.noInterestPayment)}` : card.lastHistorical ? `Último estado importado: ${formatDate(card.lastHistorical.periodEnd)} (histórico)` : "Sin estado cerrado"} formula="Saldo al corte − mensualidades MSI aún no facturadas − pagos ya realizados" />
                  <Kpi label="Pago mínimo" value={<Money value={moneyToString(s?.minimumPayment ?? ZERO)} />} hint={s && card.interestIfMinimum.greaterThan(0) ? `Pagar sólo el mínimo costaría ≈ ${formatMoney(card.interestIfMinimum)} de interés` : "Regla Banxico"} formula="Mayor entre 1.5 % del saldo revolvente + intereses + IVA y 1.25 % del límite, más MSI del periodo" />
                  <Kpi
                    label="Fecha límite de pago"
                    value={s ? formatDate(s.dueDate) : "—"}
                    hint={st ? `${st.label}${daysToDue !== null && daysToDue >= 0 && s?.status === "pending" ? ` · faltan ${daysToDue} días` : ""}` : `Próximo corte ${formatDate(card.currentCycle.periodEnd)}`}
                    favorable={s ? s.status === "paid" || s.status === "no_balance" ? true : s.status === "overdue" ? false : null : null}
                  />
                </div>

                <div className="grid gap-6 p-5">
                  <div>
                    <h3 className="mb-3 text-sm font-semibold">Compras a meses sin intereses</h3>
                    {card.plans.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Sin planes MSI activos.</p>
                    ) : (
                      <ul className="grid gap-3 lg:grid-cols-2">
                        {card.plans.map((p) => (
                          <li key={p.id} className="rounded-md border p-3">
                            <div className="flex items-baseline justify-between gap-2 text-sm">
                              <span className="truncate font-medium">{p.transaction.description}</span>
                              <span className="tabular">{formatMoney(p.transaction.amount)}</span>
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground tabular">
                              {p.progress.paidCount} de {p.months} mensualidades · faltan {formatMoney(p.progress.unbilled)}
                              {p.progress.nextPayment && ` · próxima ${formatDate(p.progress.nextPayment.dueDate)} por ${formatMoney(p.progress.nextPayment.amount)}`}
                            </p>
                            <ol className="mt-2 flex gap-0.5" aria-label="Calendario de mensualidades">
                              {p.schedule.map((inst) => (
                                <li
                                  key={inst.number}
                                  title={`${inst.number}. ${formatDate(inst.dueDate)} · ${formatMoney(inst.amount)}`}
                                  className={cn("h-1.5 flex-1 rounded-sm", inst.dueDate <= today ? "bg-primary" : "bg-secondary")}
                                />
                              ))}
                            </ol>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div>
                    <h3 className="mb-3 text-sm font-semibold">Historial de estados de cuenta</h3>
                    {card.statements.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Aún no hay cortes cerrados desde el registro de la tarjeta.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow className="hover:bg-transparent">
                              <TableHead>Corte</TableHead>
                              <TableHead className="text-right">Compras</TableHead>
                              <TableHead className="text-right">Saldo</TableHead>
                              <TableHead className="text-right">Sin intereses</TableHead>
                              <TableHead className="text-right">Pagado</TableHead>
                              <TableHead>Estado</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {card.statements.map((st2) => {
                              const meta = STATUS[st2.status];
                              return (
                                <TableRow key={st2.id}>
                                  <TableCell className="whitespace-nowrap tabular">{formatDate(st2.periodEnd)}</TableCell>
                                  <TableCell className="text-right"><Money value={moneyToString(st2.purchases)} tone="muted" /></TableCell>
                                  <TableCell className="text-right"><Money value={moneyToString(st2.closingBalance)} /></TableCell>
                                  <TableCell className="text-right"><Money value={moneyToString(st2.noInterestPayment)} /></TableCell>
                                  <TableCell className="text-right"><Money value={moneyToString(st2.paidSinceCut)} /></TableCell>
                                  <TableCell><span className={cn("inline-flex items-center gap-1 text-xs whitespace-nowrap", meta.className)}><meta.icon className="size-3.5" />{meta.label}</span></TableCell>
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </div>
                </div>
                {card.status === "ARCHIVED" && <p className="border-t px-5 py-2 text-xs"><Badge variant="outline">Archivada</Badge></p>}
              </section>
            );
          })}

          <ObligationsChart series={obligations} />
        </div>
      )}
    </>
  );
}
