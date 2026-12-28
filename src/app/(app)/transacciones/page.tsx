import type { Metadata } from "next";
import Link from "next/link";
import { Download, FileUp, Mail, Receipt, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { TransactionFilters } from "@/components/transactions/transaction-filters";
import { NewTransactionButton, TransactionTable, type TransactionRowDTO } from "@/components/transactions/transaction-table";
import { ACCOUNT_TYPE_LABEL } from "@/config/labels";
import { getUserContext } from "@/lib/auth/context";
import { toISODate } from "@/lib/dates";
import { moneyToString, toDecimal, ZERO } from "@/lib/money";
import { transactionQuerySchema } from "@/schemas/transaction";
import { getTransactionFormOptions } from "@/services/form-options-service";
import { listTransactions } from "@/services/transaction-service";

export const metadata: Metadata = { title: "Transacciones" };

type Search = Record<string, string | undefined>;

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const { user, today } = await getUserContext();
  const raw = await searchParams;
  const parsed = transactionQuerySchema.safeParse(raw);
  const query = parsed.success ? parsed.data : transactionQuerySchema.parse({});
  const [result, options] = await Promise.all([listTransactions(user.id, query), getTransactionFormOptions(user.id)]);

  const rows: TransactionRowDTO[] = result.rows.map((t) => ({
    id: t.id,
    date: toISODate(t.date),
    description: t.description,
    amount: moneyToString(t.amount),
    type: t.type,
    status: t.status,
    paymentMethod: t.paymentMethod,
    notes: t.notes,
    isExtraordinary: t.isExtraordinary,
    accountId: t.accountId,
    accountName: t.account.name,
    accountColor: t.account.color,
    destinationAccountId: t.destinationAccountId,
    destinationName: t.destinationAccount?.name ?? null,
    categoryId: t.categoryId,
    categoryName: t.category?.name ?? null,
    categoryColor: t.category?.color ?? null,
    subcategoryId: t.subcategoryId,
    subcategoryName: t.subcategory?.name ?? null,
    goalId: t.goalContribution?.goalId ?? null,
    installmentMonths: t.installment?.months ?? null,
    locked: !!t.debtPaymentId,
    recurring: !!t.recurringTransactionId,
  }));

  const income = toDecimal(result.byType.INCOME ?? ZERO);
  const expense = toDecimal(result.byType.EXPENSE ?? ZERO).minus(toDecimal(result.byType.REFUND ?? ZERO));
  const exportParams = new URLSearchParams(Object.entries(raw).filter(([k, v]) => v && k !== "page") as [string, string][]);
  const todayISO = toISODate(today);
  const filterParams = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== "page"));

  return (
    <>
      <PageHeader
        title="Transacciones"
        description="Ingresos, egresos, transferencias y ajustes. Las transferencias y pagos de tarjeta no cuentan como ingreso ni gasto."
        actions={
          <>
            <Button asChild variant="outline"><Link href="/transacciones/recurrentes"><Repeat /> Recurrentes</Link></Button>
            <Button asChild variant="outline"><Link href="/transacciones/correos"><Mail /> Correos bancarios</Link></Button>
            <Button asChild variant="outline"><Link href="/transacciones/importar"><FileUp /> Importar</Link></Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline"><Download /> Exportar</Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild><a href={`/api/export/transactions?format=csv&${exportParams}`}>CSV</a></DropdownMenuItem>
                <DropdownMenuItem asChild><a href={`/api/export/transactions?format=xlsx&${exportParams}`}>Excel (.xlsx)</a></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <NewTransactionButton options={options} today={todayISO} />
          </>
        }
      />

      <div className="mb-4 space-y-3">
        <TransactionFilters
          accounts={options.accounts.map((a) => ({ value: a.id, label: a.name, color: a.color, group: ACCOUNT_TYPE_LABEL[a.type] }))}
          categories={options.categories.map((c) => ({ value: c.id, label: c.name, color: c.color, group: c.kind === "INCOME" ? "Ingresos" : "Gastos" }))}
        />
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Ingresos</dt><dd><Money value={moneyToString(income)} className="font-medium" /></dd></div>
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Gasto neto</dt><dd><Money value={moneyToString(expense)} className="font-medium" /></dd></div>
          <div className="flex gap-1.5"><dt className="text-muted-foreground">Balance</dt><dd><Money value={moneyToString(income.minus(expense))} tone="auto" signed className="font-medium" /></dd></div>
          <div className="text-xs text-muted-foreground self-center">Totales confirmados de los filtros actuales</div>
        </dl>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title={result.total === 0 && Object.keys(filterParams).length === 0 ? "Aún no hay movimientos" : "Sin resultados"}
          description={Object.keys(filterParams).length ? "Ningún movimiento coincide con los filtros." : "Registra tu primer movimiento o importa un estado de cuenta."}
          action={<NewTransactionButton options={options} today={todayISO} label="Registrar movimiento" />}
        />
      ) : (
        <>
          <TransactionTable rows={rows} options={options} today={todayISO} />
          <Pagination page={query.page} pageCount={result.pageCount} total={result.total} pageSize={query.pageSize} basePath="/transacciones" params={filterParams} />
        </>
      )}
    </>
  );
}
