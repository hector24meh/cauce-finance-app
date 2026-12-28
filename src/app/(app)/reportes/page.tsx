import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, FileSpreadsheet, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarList } from "@/components/charts/bar-list";
import { Kpi, KpiStrip, Section } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { getUserContext } from "@/lib/auth/context";
import { nextMonth, previousMonth } from "@/lib/dates";
import { formatDate, formatMoney, formatPercent } from "@/lib/format";
import { moneyToString } from "@/lib/money";
import { monthlyReport, parseMonthParam } from "@/services/report-service";

export const metadata: Metadata = { title: "Reportes" };

const key = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;

function ExportLinks({ href, formats }: { href: string; formats: ("pdf" | "xlsx" | "csv")[] }) {
  const labels = { pdf: "PDF", xlsx: "Excel", csv: "CSV" };
  const icons = { pdf: FileText, xlsx: FileSpreadsheet, csv: Download };
  return (
    <div className="flex flex-wrap gap-1.5">
      {formats.map((f) => {
        const Icon = icons[f];
        return <Button key={f} asChild size="sm" variant="outline"><a href={`${href}${href.includes("?") ? "&" : "?"}format=${f}`}><Icon /> {labels[f]}</a></Button>;
      })}
    </div>
  );
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const { user, today } = await getUserContext();
  const { year, month } = parseMonthParam((await searchParams).mes, today);
  const r = await monthlyReport(user.id, year, month, today);
  const prev = previousMonth(year, month);
  const next = nextMonth(year, month);
  const monthKey = key(year, month);

  return (
    <>
      <PageHeader title="Reportes" description="Reporte mensual y exportaciones de tus datos en PDF, Excel y CSV." />
      <div className="space-y-6">
        <Section title="Exportaciones" description="Archivos generados al momento con tus datos actuales.">
          <ul className="divide-y">
            {[
              { title: `Reporte mensual · ${r.label}`, desc: "Resumen, gasto por categoría vs. presupuesto, mayores gastos, balance, deudas y metas.", href: `/api/export/report?month=${monthKey}`, formats: ["pdf", "xlsx", "csv"] as const },
              { title: "Resumen financiero", desc: "Situación al día de hoy con Financial Health Score y recomendaciones.", href: "/api/export/summary", formats: ["pdf", "xlsx"] as const },
              { title: "Transacciones", desc: "Todos los movimientos con categorías, cuentas y fechas de auditoría.", href: "/api/export/transactions", formats: ["xlsx", "csv"] as const },
              { title: "Presupuestos", desc: "Límites, consumido y restante por categoría de cada periodo.", href: "/api/export/budgets", formats: ["xlsx", "csv"] as const },
              { title: "Historial de deudas", desc: "Pagos con desglose de capital e intereses y estado de cada deuda.", href: "/api/export/debts", formats: ["xlsx", "csv"] as const },
              { title: "Proyecciones", desc: "Flujo de efectivo mensual a 12 meses en escenarios optimista, base y pesimista.", href: "/api/export/projection", formats: ["xlsx", "csv"] as const },
            ].map((e) => (
              <li key={e.title} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div><p className="text-sm font-medium">{e.title}</p><p className="text-xs text-muted-foreground">{e.desc}</p></div>
                <ExportLinks href={e.href} formats={[...e.formats]} />
              </li>
            ))}
          </ul>
        </Section>

        <div className="flex items-center gap-2">
          <Button asChild variant="outline" size="icon" aria-label="Mes anterior"><Link href={`/reportes?mes=${key(prev.year, prev.month)}`}><ChevronLeft /></Link></Button>
          <p className="min-w-40 text-center font-medium">{r.label}</p>
          <Button asChild variant="outline" size="icon" aria-label="Mes siguiente"><Link href={`/reportes?mes=${key(next.year, next.month)}`}><ChevronRight /></Link></Button>
        </div>

        <KpiStrip>
          <Kpi label="Ingresos" value={<Money value={moneyToString(r.income)} />} hint={`${r.previous.label}: ${formatMoney(r.previous.income)}`} />
          <Kpi label="Gastos" value={<Money value={moneyToString(r.expense)} />} hint={`${r.previous.label}: ${formatMoney(r.previous.expense)}`} />
          <Kpi label="Balance" value={<Money value={moneyToString(r.balance)} tone="auto" signed />} hint={`Tasa de ahorro ${formatPercent(r.savingsRate)}`} />
          <Kpi label="Patrimonio neto al cierre" value={<Money value={moneyToString(r.sheet.netWorth)} />} hint={`al ${formatDate(r.period.asOf)}`} />
        </KpiStrip>

        <div className="grid gap-6 xl:grid-cols-2">
          <Section title="Gasto por categoría" description={r.budgetTotal ? `Presupuesto del mes: ${formatMoney(r.budgetTotal)}` : "Sin presupuesto para este mes"}>
            {r.categories.length === 0 ? <p className="text-sm text-muted-foreground">Sin gastos registrados.</p> : (
              <BarList items={r.categories.filter((c) => c.spent.greaterThan(0)).map((c) => ({ key: c.id, label: c.name, dotColor: c.color, value: c.spent.toNumber(), valueLabel: formatMoney(c.spent), secondary: c.limit ? `de ${formatMoney(c.limit)}` : `${c.share.toFixed(1)}%`, percent: c.usedPct ? c.usedPct.toNumber() : undefined, status: c.status ?? undefined }))} />
            )}
          </Section>
          <Section title="Mayores gastos del mes">
            {r.topExpenses.length === 0 ? <p className="text-sm text-muted-foreground">Sin gastos.</p> : (
              <Table>
                <TableHeader><TableRow className="hover:bg-transparent"><TableHead>Descripción</TableHead><TableHead className="hidden sm:table-cell">Fecha</TableHead><TableHead className="text-right">Monto</TableHead></TableRow></TableHeader>
                <TableBody>
                  {r.topExpenses.map((t, i) => (
                    <TableRow key={i}><TableCell className="max-w-[260px]"><span className="block truncate">{t.description}</span><span className="text-xs text-muted-foreground">{t.category?.name} · {t.account.name}</span></TableCell><TableCell className="hidden text-muted-foreground tabular sm:table-cell">{formatDate(t.date)}</TableCell><TableCell className="text-right tabular">{formatMoney(t.amount)}</TableCell></TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}
