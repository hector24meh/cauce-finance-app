import type { Metadata } from "next";
import Link from "next/link";
import dynamic from "next/dynamic";
import { notFound } from "next/navigation";
import { ArrowLeft, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DebtPaymentDialog, DeleteDebtPaymentButton } from "@/components/debts/debt-dialogs";
import { Kpi, KpiStrip, Section } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { DEBT_KIND_LABEL, PAYMENT_FREQUENCY_LABEL } from "@/config/labels";
import { getUserContext } from "@/lib/auth/context";
import { db } from "@/lib/db";
import { toISODate } from "@/lib/dates";
import { formatDate, formatMoney } from "@/lib/format";
import { moneyToString } from "@/lib/money";
import { listDebts } from "@/services/debt-service";

const DebtSimulator = dynamic(() => import("@/components/debts/debt-simulators").then((m) => m.DebtSimulator));

export const metadata: Metadata = { title: "Detalle de deuda" };

export default async function DebtDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, today } = await getUserContext();
  const { id } = await params;
  const [debts, accounts] = await Promise.all([
    listDebts(user.id, today),
    db.account.findMany({ where: { userId: user.id, status: "ACTIVE", type: { not: "CREDIT_CARD" } }, select: { id: true, name: true, color: true } }),
  ]);
  const d = debts.find((x) => x.id === id);
  if (!d) notFound();
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));

  return (
    <>
      <Link href="/deudas" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Deudas</Link>
      <PageHeader
        title={d.name}
        description={<>{DEBT_KIND_LABEL[d.kind]}{d.lender && ` · ${d.lender}`} · {d.annualInterestRate.toFixed(2)} % anual · {d.termPeriods} pagos {PAYMENT_FREQUENCY_LABEL[d.frequency].toLowerCase()}es · inicio {formatDate(d.startDate)} {d.status === "PAID_OFF" && <Badge variant="outline">Liquidada</Badge>}</>}
        actions={d.status === "ACTIVE" && <DebtPaymentDialog debt={{ id: d.id, name: d.name, paymentAmount: d.paymentAmount.toFixed(2), paymentAccountId: d.paymentAccountId }} accounts={accounts} today={toISODate(today)} trigger={<Button>Registrar pago</Button>} />}
      />
      <KpiStrip className="mb-6">
        <Kpi label="Saldo pendiente" value={<Money value={moneyToString(d.outstanding)} code />} hint={`Capital pagado ${formatMoney(d.principalPaid)}`} formula="Monto original − Σ capital pagado" />
        <Kpi label="Pago periódico" value={<Money value={moneyToString(d.paymentAmount)} />} hint={d.nextPaymentDate ? `Próximo: ${formatDate(d.nextPaymentDate)}` : "Sin pagos pendientes"} favorable={d.overdue ? false : null} />
        <Kpi label="Intereses pagados" value={<Money value={moneyToString(d.interestPaid)} />} hint={`Por pagar ≈ ${formatMoney(d.projectedInterest)}`} />
        <Kpi label="Vencimiento" value={d.projectedPayoff ? formatDate(d.projectedPayoff) : "—"} hint={d.maturityDate ? `Contractual: ${formatDate(d.maturityDate)}` : undefined} />
      </KpiStrip>

      <Tabs defaultValue="amortizacion">
        <TabsList className="mb-4">
          <TabsTrigger value="amortizacion">Tabla de amortización</TabsTrigger>
          <TabsTrigger value="pagos">Historial de pagos ({d.payments.length})</TabsTrigger>
          {d.status === "ACTIVE" && <TabsTrigger value="simulador">Simulador</TabsTrigger>}
        </TabsList>
        <TabsContent value="amortizacion">
          <section className="overflow-hidden rounded-lg border bg-card">
            <header className="border-b px-5 py-3.5">
              <h2 className="text-[14px] font-semibold">Calendario vigente</h2>
              <p className="text-xs text-muted-foreground">Desde el saldo actual con el pago pactado; refleja abonos extraordinarios ya aplicados.</p>
            </header>
            {!d.remaining ? (
              <p className="px-5 py-10 text-center text-sm text-muted-foreground">La deuda está liquidada.</p>
            ) : (
              <div className="max-h-[560px] overflow-auto">
                <Table>
                  <TableHeader className="sticky top-0 bg-card">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="pl-5">#</TableHead><TableHead>Fecha</TableHead><TableHead className="text-right">Pago</TableHead><TableHead className="text-right">Interés</TableHead><TableHead className="text-right">Capital</TableHead><TableHead className="pr-5 text-right">Saldo</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.remaining.rows.map((r) => (
                      <TableRow key={r.period}>
                        <TableCell className="pl-5 text-muted-foreground tabular">{r.period}</TableCell>
                        <TableCell className="tabular">{formatDate(r.date)}</TableCell>
                        <TableCell className="text-right"><Money value={moneyToString(r.payment)} /></TableCell>
                        <TableCell className="text-right"><Money value={moneyToString(r.interest)} tone="muted" /></TableCell>
                        <TableCell className="text-right"><Money value={moneyToString(r.principal)} /></TableCell>
                        <TableCell className="pr-5 text-right"><Money value={moneyToString(r.balance)} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        </TabsContent>
        <TabsContent value="pagos">
          <section className="overflow-hidden rounded-lg border bg-card">
            {d.payments.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-muted-foreground">Sin pagos registrados.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent"><TableHead className="pl-5">Fecha</TableHead><TableHead>Cuenta</TableHead><TableHead className="text-right">Capital</TableHead><TableHead className="text-right">Interés</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="w-12" /></TableRow>
                </TableHeader>
                <TableBody>
                  {[...d.payments].reverse().map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="pl-5 tabular">{formatDate(p.date)} {p.isExtra && <Badge variant="outline" className="ml-1">Extra</Badge>}</TableCell>
                      <TableCell className="text-muted-foreground">{accountName.get(p.fromAccountId) ?? "—"}</TableCell>
                      <TableCell className="text-right"><Money value={moneyToString(p.principal)} /></TableCell>
                      <TableCell className="text-right"><Money value={moneyToString(p.interest)} tone="muted" /></TableCell>
                      <TableCell className="text-right font-medium"><Money value={moneyToString(p.principal.plus(p.interest))} /></TableCell>
                      <TableCell className="pr-3"><DeleteDebtPaymentButton paymentId={p.id} trigger={<Button size="icon-sm" variant="ghost" aria-label="Eliminar pago"><Trash2 /></Button>} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </section>
        </TabsContent>
        {d.status === "ACTIVE" && d.remaining && d.nextPaymentDate && (
          <TabsContent value="simulador">
            <Section title="Simulador de pagos" description="Abonos extraordinarios, reducción de plazo o de mensualidad, y estimación de intereses.">
              <DebtSimulator
                outstanding={d.outstanding.toFixed(2)}
                annualRatePct={d.annualInterestRate.toFixed(4)}
                frequency={d.frequency}
                remainingPeriods={d.remaining.periods}
                payment={d.paymentAmount.toFixed(2)}
                nextPaymentDate={toISODate(d.nextPaymentDate)}
              />
            </Section>
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}
