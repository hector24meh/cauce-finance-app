import type { Metadata } from "next";
import Link from "next/link";
import { Archive, Plus, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AccountActions } from "@/components/accounts/account-actions";
import { AccountFormDialog } from "@/components/accounts/account-form-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Kpi, KpiStrip } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { ACCOUNT_TYPE_LABEL } from "@/config/labels";
import { getUserContext } from "@/lib/auth/context";
import { toISODate } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { moneyToString, negateMoney, sumBy } from "@/lib/money";
import { balanceSheet, listAccountsWithBalances } from "@/services/account-service";
import { type AccountDTO, toAccountDTO } from "@/types/dto";

export const metadata: Metadata = { title: "Cuentas" };

const GROUPS = [
  { key: "liquid", title: "Disponible", match: (a: AccountDTO) => ["CHECKING", "CASH", "SAVINGS", "DIGITAL"].includes(a.type) },
  { key: "investment", title: "Inversiones", match: (a: AccountDTO) => a.type === "INVESTMENT" },
  { key: "credit", title: "Tarjetas de crédito", match: (a: AccountDTO) => a.type === "CREDIT_CARD" },
];

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ archivadas?: string }> }) {
  const { user, today } = await getUserContext();
  const showArchived = (await searchParams).archivadas === "1";
  const [accounts, sheet] = await Promise.all([
    listAccountsWithBalances(user.id, { includeArchived: true }),
    balanceSheet(user.id),
  ]);
  const dtos = accounts.map(toAccountDTO).filter((a) => showArchived || a.status === "ACTIVE");
  const archivedCount = accounts.filter((a) => a.status === "ARCHIVED").length;
  const todayISO = toISODate(today);

  return (
    <>
      <PageHeader
        title="Cuentas"
        description="Saldos calculados a partir del libro mayor: saldo inicial más movimientos confirmados."
        actions={
          <>
            {archivedCount > 0 && (
              <Button asChild variant="outline">
                <Link href={showArchived ? "/cuentas" : "/cuentas?archivadas=1"}>
                  <Archive /> {showArchived ? "Ocultar archivadas" : `Archivadas (${archivedCount})`}
                </Link>
              </Button>
            )}
            <AccountFormDialog today={todayISO} trigger={<Button><Plus /> Nueva cuenta</Button>} />
          </>
        }
      />

      <KpiStrip className="mb-6">
        <Kpi label="Liquidez disponible" value={<Money value={moneyToString(sheet.liquidAssets)} />} hint="Efectivo, débito, ahorro y digitales" />
        <Kpi label="Inversiones" value={<Money value={moneyToString(sheet.investmentAssets)} />} />
        <Kpi label="Deuda en tarjetas" value={<Money value={moneyToString(sheet.creditCardDebt)} />} />
        <Kpi
          label="Patrimonio neto"
          value={<Money value={moneyToString(sheet.netWorth)} tone={sheet.netWorth.isNegative() ? "negative" : "none"} />}
          formula="Activos totales − pasivos totales (tarjetas y préstamos)."
        />
      </KpiStrip>

      {dtos.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="Aún no tienes cuentas"
          description="Registra tus cuentas bancarias, efectivo, tarjetas e inversiones para comenzar a llevar tu libro mayor."
          action={<AccountFormDialog today={todayISO} trigger={<Button><Plus /> Crear primera cuenta</Button>} />}
        />
      ) : (
        <div className="space-y-6">
          {GROUPS.map((g) => {
            const items = dtos.filter(g.match);
            if (items.length === 0) return null;
            const isCredit = g.key === "credit";
            return (
              <section key={g.key} className="overflow-hidden rounded-lg border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-[40%] pl-5">{g.title}</TableHead>
                      <TableHead className="hidden md:table-cell">Tipo</TableHead>
                      {isCredit && <TableHead className="hidden text-right lg:table-cell">Límite</TableHead>}
                      {isCredit && <TableHead className="hidden text-right lg:table-cell">Disponible</TableHead>}
                      {isCredit && <TableHead className="hidden text-right sm:table-cell">Utilización</TableHead>}
                      {!isCredit && <TableHead className="hidden text-right sm:table-cell">Con pendientes</TableHead>}
                      <TableHead className="text-right">{isCredit ? "Saldo adeudado" : "Saldo"}</TableHead>
                      <TableHead className="w-10" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((a) => {
                      const owed = isCredit ? negateMoney(a.balance) : a.balance;
                      return (
                        <TableRow key={a.id}>
                          <TableCell className="pl-5">
                            <Link href={`/cuentas/${a.id}`} className="flex items-center gap-3 hover:underline">
                              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: a.color }} aria-hidden />
                              <span className="min-w-0">
                                <span className="block truncate font-medium">{a.name}</span>
                                {a.institution && <span className="block truncate text-xs text-muted-foreground">{a.institution}{a.creditCard?.lastFour ? ` · ${a.creditCard.lastFour}` : ""}</span>}
                              </span>
                              {a.status === "ARCHIVED" && <Badge variant="outline">Archivada</Badge>}
                            </Link>
                          </TableCell>
                          <TableCell className="hidden text-muted-foreground md:table-cell">{ACCOUNT_TYPE_LABEL[a.type]}</TableCell>
                          {isCredit && <TableCell className="hidden text-right lg:table-cell"><Money value={a.creditCard?.creditLimit ?? "0"} tone="muted" /></TableCell>}
                          {isCredit && <TableCell className="hidden text-right lg:table-cell"><Money value={a.creditCard?.available ?? "0"} /></TableCell>}
                          {isCredit && (
                            <TableCell className="hidden text-right tabular sm:table-cell">
                              <span className={Number(a.creditCard?.utilization ?? 0) > 30 ? "text-warning" : ""}>{a.creditCard?.utilization ?? "—"}%</span>
                            </TableCell>
                          )}
                          {!isCredit && <TableCell className="hidden text-right sm:table-cell"><Money value={a.projectedBalance} tone="muted" /></TableCell>}
                          <TableCell className="text-right font-medium"><Money value={owed} tone={!isCredit && Number(a.balance) < 0 ? "negative" : "none"} /></TableCell>
                          <TableCell className="pr-3 text-right"><AccountActions account={a} today={todayISO} /></TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                  <TableFooter>
                    <TableRow className="hover:bg-transparent">
                      <TableCell className="pl-5 text-muted-foreground" colSpan={1}>Total</TableCell>
                      <TableCell className="hidden md:table-cell" />
                      {isCredit && <TableCell className="hidden lg:table-cell" />}
                      {isCredit && <TableCell className="hidden lg:table-cell" />}
                      <TableCell className="hidden sm:table-cell" />
                      <TableCell className="text-right font-semibold tabular">
                        {formatMoney(sumBy(items, (a) => (isCredit ? negateMoney(a.balance) : a.balance)))}
                      </TableCell>
                      <TableCell />
                    </TableRow>
                  </TableFooter>
                </Table>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
