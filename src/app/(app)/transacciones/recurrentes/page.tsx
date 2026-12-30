import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Plus, Repeat } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { GenerateDueButton, RecurringFormDialog, RecurringRowActions } from "@/components/recurring/recurring-ui";
import { EmptyState } from "@/components/shared/empty-state";
import { Kpi, KpiStrip } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { FREQUENCY_LABEL, TRANSACTION_TYPE_LABEL } from "@/config/labels";
import { getUserContext } from "@/lib/auth/context";
import { addDays, toISODate } from "@/lib/dates";
import { occurrencesBetween } from "@/lib/finance/recurrence";
import { formatDate } from "@/lib/format";
import { moneyToString } from "@/lib/money";
import type { RecurringInput } from "@/schemas/recurring";
import { getTransactionFormOptions } from "@/services/form-options-service";
import { listRecurring, monthlyEquivalent, recurringMonthlyTotals } from "@/services/recurring-service";

export const metadata: Metadata = { title: "Movimientos recurrentes" };

export default async function RecurringPage() {
  const { user, today } = await getUserContext();
  const [rules, options, totals] = await Promise.all([listRecurring(user.id), getTransactionFormOptions(user.id), recurringMonthlyTotals(user.id)]);
  const todayISO = toISODate(today);
  const firstAccount = options.accounts.find((a) => a.status === "ACTIVE" && a.type !== "CREDIT_CARD");
  const blank: RecurringInput = {
    description: "",
    amount: "",
    type: "EXPENSE",
    categoryId: null,
    subcategoryId: null,
    accountId: firstAccount?.id ?? "",
    destinationAccountId: null,
    paymentMethod: "DIRECT_DEBIT",
    frequency: "MONTHLY",
    startDate: todayISO,
    endDate: null,
    autoCreate: true,
    isActive: true,
    notes: null,
    reminderDaysBefore: null,
    isVariable: false,
    incomeKind: null,
    monthDays: [],
  };

  return (
    <>
      <Link href="/transacciones" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Movimientos</Link>
      <PageHeader
        title="Movimientos recurrentes"
        description="Tu nómina, otros ingresos y tus pagos fijos (renta, servicios, suscripciones). Alimentan el flujo de efectivo proyectado y los avisos de próximos pagos."
        actions={<><GenerateDueButton /><RecurringFormDialog title="Nueva regla" initial={blank} options={options} trigger={<Button><Plus /> Nueva regla</Button>} /></>}
      />
      <KpiStrip className="mb-6 lg:grid-cols-3">
        <Kpi label="Ingreso recurrente mensual" value={<Money value={moneyToString(totals.income)} />} formula="Σ monto × ocurrencias por mes (quincenal × 2, semanal × 52/12…)" />
        <Kpi label="Gasto recurrente mensual" value={<Money value={moneyToString(totals.expense)} />} />
        <Kpi label="Margen recurrente" value={<Money value={moneyToString(totals.income.minus(totals.expense))} tone="auto" signed />} hint="Antes de gastos variables" />
      </KpiStrip>
      {rules.length === 0 ? (
        <EmptyState icon={Repeat} title="Sin reglas recurrentes" description="Registra tu salario y tus pagos fijos para proyectar tu flujo de efectivo." action={<RecurringFormDialog title="Nueva regla" initial={blank} options={options} trigger={<Button><Plus /> Crear regla</Button>} />} />
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">Descripción</TableHead>
                <TableHead className="hidden md:table-cell">Frecuencia</TableHead>
                <TableHead className="hidden lg:table-cell">Cuenta</TableHead>
                <TableHead>Próxima</TableHead>
                <TableHead className="text-right">Monto</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Equiv. mensual</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((r) => {
                const next = r.isActive ? occurrencesBetween(r, r.lastGeneratedOn ? addDays(r.lastGeneratedOn, 1) : r.startDate, addDays(today, 800), 1)[0] : undefined;
                const initial: RecurringInput = {
                  description: r.description, amount: r.amount.toFixed(2), type: r.type as RecurringInput["type"], categoryId: r.categoryId, subcategoryId: r.subcategoryId,
                  accountId: r.accountId, destinationAccountId: r.destinationAccountId, paymentMethod: r.paymentMethod, frequency: r.frequency,
                  startDate: toISODate(r.startDate), endDate: r.endDate ? toISODate(r.endDate) : null, autoCreate: r.autoCreate, isActive: r.isActive,
                  notes: r.notes, reminderDaysBefore: r.reminderDaysBefore, isVariable: r.isVariable, incomeKind: (r.incomeKind as RecurringInput["incomeKind"]) ?? null, monthDays: r.monthDays,
                };
                return (
                  <TableRow key={r.id} className={r.isActive ? "" : "opacity-60"}>
                    <TableCell className="pl-5">
                      <div className="flex items-center gap-2 font-medium">
                        {r.category && <span className="size-2 rounded-full" style={{ backgroundColor: r.category.color }} />}
                        {r.description}
                        {!r.isActive && <Badge variant="outline">Inactiva</Badge>}
                        {!r.autoCreate && r.isActive && <Badge variant="outline">Manual</Badge>}
                      </div>
                      <div className="text-xs text-muted-foreground">{TRANSACTION_TYPE_LABEL[r.type]}{r.category ? ` · ${r.category.name}` : ""} · {r._count.transactions} generados</div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{FREQUENCY_LABEL[r.frequency]}</TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">{r.account.name}{r.destinationAccount ? ` → ${r.destinationAccount.name}` : ""}</TableCell>
                    <TableCell className="tabular text-muted-foreground">{next ? formatDate(next) : "—"}</TableCell>
                    <TableCell className="text-right font-medium"><Money value={moneyToString(r.amount)} /></TableCell>
                    <TableCell className="hidden text-right sm:table-cell"><Money value={moneyToString(monthlyEquivalent(r))} tone="muted" /></TableCell>
                    <TableCell className="pr-3"><RecurringRowActions ruleId={r.id} name={r.description} initial={initial} options={options} /></TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
