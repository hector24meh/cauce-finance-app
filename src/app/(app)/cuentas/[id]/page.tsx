import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil, Receipt } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AccountFormDialog } from "@/components/accounts/account-form-dialog";
import dynamic from "next/dynamic";
import { EmptyState } from "@/components/shared/empty-state";
import { Kpi, KpiStrip } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { ACCOUNT_TYPE_LABEL, TRANSACTION_STATUS_LABEL, TRANSACTION_TYPE_LABEL } from "@/config/labels";
import { getUserContext } from "@/lib/auth/context";
import { addDays, toISODate } from "@/lib/dates";
import { formatDate } from "@/lib/format";
import { moneyToString, negateMoney } from "@/lib/money";
import { accountHistory } from "@/repositories/ledger-repository";
import { getAccount } from "@/services/account-service";
import { dailyBalanceSeries } from "@/services/balance-history-service";
import { toAccountDTO } from "@/types/dto";

const BalanceChart = dynamic(() => import("@/components/accounts/balance-chart").then((m) => m.BalanceChart));

export const metadata: Metadata = { title: "Detalle de cuenta" };
const PAGE_SIZE = 50;

export default async function AccountDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const { user, today } = await getUserContext();
  const { id } = await params;
  const page = Math.max(Number((await searchParams).page) || 1, 1);
  const account = await getAccount(user.id, id);
  if (!account) notFound();

  const isCard = account.type === "CREDIT_CARD";
  const [history, series] = await Promise.all([
    accountHistory(user.id, account.id, account.effectiveInitial, page, PAGE_SIZE),
    dailyBalanceSeries(user.id, [{ id: account.id, initialBalance: account.effectiveInitial }], addDays(today, -364), today),
  ]);
  const dto = toAccountDTO(account);
  const pageCount = Math.max(Math.ceil(history.total / PAGE_SIZE), 1);
  const pending = account.projectedBalance.minus(account.balance);
  const show = (v: string) => (isCard ? negateMoney(v) : v);

  return (
    <>
      <Link href="/cuentas" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Cuentas
      </Link>
      <PageHeader
        title={account.name}
        description={
          <span className="flex items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ backgroundColor: account.color }} aria-hidden />
            {ACCOUNT_TYPE_LABEL[account.type]}
            {account.institution && ` · ${account.institution}`}
            {account.status === "ARCHIVED" && <Badge variant="outline">Archivada</Badge>}
          </span>
        }
        actions={<AccountFormDialog account={dto} today={toISODate(today)} trigger={<Button variant="outline"><Pencil /> Editar</Button>} />}
      />

      <KpiStrip className="mb-6">
        <Kpi label={isCard ? "Saldo adeudado" : "Saldo confirmado"} value={<Money value={show(moneyToString(account.balance))} code />} />
        <Kpi label="Movimientos pendientes" value={<Money value={show(moneyToString(pending))} tone="muted" />} hint="Aún no afectan el saldo" />
        {isCard && account.creditCard ? (
          <>
            <Kpi label="Crédito disponible" value={<Money value={moneyToString(account.creditCard.available)} />} />
            <Kpi label="Utilización" value={`${account.creditCard.utilization?.toFixed(1) ?? "—"}%`} hint="Recomendado: < 30 %" formula="Saldo utilizado / límite de crédito × 100" />
          </>
        ) : (
          <>
            <Kpi label="Saldo inicial" value={<Money value={moneyToString(account.initialBalance)} tone="muted" />} hint={`al ${formatDate(account.openedOn)}`} />
            <Kpi label="Movimientos" value={history.total.toLocaleString("es-MX")} />
          </>
        )}
      </KpiStrip>

      <div className="mb-6">
        <BalanceChart
          title={isCard ? "Evolución del saldo (negativo = adeudo)" : "Evolución del saldo"}
          description="Últimos 12 meses, saldo confirmado al cierre de cada día"
          points={series.map((p) => ({ date: p.date, balance: moneyToString(p.balance) }))}
        />
      </div>

      <section className="overflow-hidden rounded-lg border bg-card">
        <header className="border-b px-5 py-3.5">
          <h2 className="text-[14px] font-semibold">Historial de movimientos</h2>
        </header>
        {history.rows.length === 0 ? (
          <EmptyState icon={Receipt} title="Sin movimientos" description="Los movimientos que registres en esta cuenta aparecerán aquí." className="m-5" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Fecha</TableHead>
                <TableHead>Descripción</TableHead>
                <TableHead className="hidden md:table-cell">Tipo</TableHead>
                <TableHead className="text-right">Importe</TableHead>
                <TableHead className="hidden pr-5 text-right sm:table-cell">Saldo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {history.rows.map((r) => (
                <TableRow key={r.id} className={r.status !== "CLEARED" ? "text-muted-foreground" : ""}>
                  <TableCell className="pl-5 whitespace-nowrap tabular">{formatDate(r.date)}</TableCell>
                  <TableCell className="max-w-[320px]">
                    <span className="block truncate">{r.description}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.categoryName ?? (r.counterpartName ? `${r.effect.isNegative() ? "Hacia" : "Desde"} ${r.counterpartName}` : "")}
                      {r.status !== "CLEARED" && ` · ${TRANSACTION_STATUS_LABEL[r.status as keyof typeof TRANSACTION_STATUS_LABEL]}`}
                    </span>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{TRANSACTION_TYPE_LABEL[r.type as keyof typeof TRANSACTION_TYPE_LABEL]}</TableCell>
                  <TableCell className="text-right"><Money value={moneyToString(r.effect)} signed tone={r.status === "CLEARED" ? "auto" : "muted"} /></TableCell>
                  <TableCell className="hidden pr-5 text-right sm:table-cell">
                    {r.runningBalance ? <Money value={show(moneyToString(r.runningBalance))} /> : <span className="text-muted-foreground">—</span>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {history.total > PAGE_SIZE && (
          <div className="border-t px-4">
            <Pagination page={page} pageCount={pageCount} total={history.total} pageSize={PAGE_SIZE} basePath={`/cuentas/${account.id}`} params={{}} />
          </div>
        )}
      </section>
    </>
  );
}
