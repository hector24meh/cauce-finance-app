import type { NextRequest } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { ReportPdf } from "@/components/reports/report-pdf";
import { ACCOUNT_TYPE_LABEL, DEBT_KIND_LABEL } from "@/config/labels";
import { apiUser } from "@/lib/auth/api";
import { db } from "@/lib/db";
import { parseISODate, todayInTimeZone, toISODate } from "@/lib/dates";
import { type ExportColumn, fileResponse, MONEY_FMT, toCSV, toXLSX } from "@/lib/export";
import { forecastCashflow, SCENARIO_PRESETS } from "@/lib/finance/forecast";
import type { RecurrenceFrequency } from "@/lib/finance/recurrence";
import { formatDateTime } from "@/lib/format";
import { logger } from "@/lib/logger";
import { toDecimal } from "@/lib/money";
import { audit } from "@/services/audit-service";
import { budgetRange, getBudgetStatus } from "@/services/budget-service";
import { forecastInputs } from "@/services/cashflow-service";
import { listDebts } from "@/services/debt-service";
import { financialSummary, monthlyReport, parseMonthParam } from "@/services/report-service";

type Row = Record<string, string | number | null>;
const money = (v: { toString(): string }, xlsx: boolean) => (xlsx ? toDecimal(v).toNumber() : toDecimal(v).toFixed(2));
const col = (header: string, key: string, numFmt?: string, width?: number): ExportColumn<Row> => ({ header, value: (r) => r[key] ?? "", numFmt, width });

async function tabular(name: string, format: "csv" | "xlsx", sheets: { name: string; rows: Row[]; columns: ExportColumn<Row>[] }[]) {
  if (format === "csv") return fileResponse(toCSV(sheets[0].rows, sheets[0].columns), `${name}.csv`, "csv");
  return fileResponse(await toXLSX(sheets as never), `${name}.xlsx`, "xlsx");
}

/**
 * Exportaciones: report (mensual), summary (resumen financiero), budgets, debts, projection.
 * Formatos: csv, xlsx y pdf (report/summary). Sólo datos del usuario autenticado.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ kind: string }> }) {
  const user = await apiUser();
  if (user instanceof Response) return user;
  const { kind } = await params;
  const sp = request.nextUrl.searchParams;
  const format = sp.get("format") === "pdf" ? "pdf" : sp.get("format") === "xlsx" ? "xlsx" : "csv";
  const xlsx = format === "xlsx";
  const today = todayInTimeZone(user.timezone);
  const stamp = toISODate(today);

  try {
    await audit({ userId: user.id, action: "export", entity: kind, metadata: { format } });

    if (kind === "report" || kind === "summary") {
      const { year, month } = parseMonthParam(sp.get("month") ?? undefined, today);
      const { report, health } = kind === "report" ? { report: await monthlyReport(user.id, year, month, today), health: undefined } : await financialSummary(user.id, today);
      const name = kind === "report" ? `reporte-${year}-${String(month).padStart(2, "0")}` : `resumen-financiero-${stamp}`;
      if (format === "pdf") {
        const buffer = await renderToBuffer(ReportPdf({ report, userName: user.name, generatedAt: formatDateTime(new Date(), user.timezone), health }));
        return fileResponse(Buffer.from(buffer), `${name}.pdf`, "pdf");
      }
      const summaryRows: Row[] = [
        { concept: "Ingresos", value: money(report.income, xlsx) },
        { concept: "Gastos", value: money(report.expense, xlsx) },
        { concept: "Balance", value: money(report.balance, xlsx) },
        { concept: "Tasa de ahorro (%)", value: report.savingsRate ? report.savingsRate.toFixed(2) : "" },
        { concept: "Activos", value: money(report.sheet.totalAssets, xlsx) },
        { concept: "Pasivos", value: money(report.sheet.totalLiabilities, xlsx) },
        { concept: "Patrimonio neto", value: money(report.sheet.netWorth, xlsx) },
      ];
      const categoryRows: Row[] = report.categories.map((c) => ({ name: c.name, spent: money(c.spent, xlsx), limit: c.limit ? money(c.limit, xlsx) : "", used: c.usedPct?.toFixed(1) ?? "", share: c.share.toFixed(1) }));
      const accountRows: Row[] = report.accounts.map((a) => ({ name: a.name, type: ACCOUNT_TYPE_LABEL[a.type], balance: money(a.balance, xlsx) }));
      return tabular(name, format === "csv" ? "csv" : "xlsx", [
        { name: "Categorías", rows: categoryRows, columns: [col("Categoría", "name", undefined, 28), col("Gastado", "spent", MONEY_FMT), col("Presupuesto", "limit", MONEY_FMT), col("Uso %", "used"), col("Participación %", "share")] },
        { name: "Resumen", rows: summaryRows, columns: [col("Concepto", "concept", undefined, 28), col("Valor", "value", MONEY_FMT)] },
        { name: "Cuentas", rows: accountRows, columns: [col("Cuenta", "name", undefined, 28), col("Tipo", "type"), col("Saldo", "balance", MONEY_FMT)] },
      ]);
    }

    if (format === "pdf") return Response.json({ error: "PDF disponible para reportes y resumen" }, { status: 400 });

    if (kind === "budgets") {
      const budgets = await db.budget.findMany({ where: { userId: user.id }, orderBy: [{ year: "desc" }, { month: "desc" }], select: { id: true } });
      const rows: Row[] = [];
      for (const b of budgets.slice(0, 36)) {
        const st = await getBudgetStatus(user.id, b.id, today);
        if (!st) continue;
        const { start } = budgetRange(st.budget);
        for (const i of st.items) rows.push({ period: st.budget.period === "ANNUAL" ? String(st.budget.year) : toISODate(start).slice(0, 7), budget: st.budget.name, category: i.category.name, limit: money(i.limit, xlsx), spent: money(i.spent, xlsx), remaining: money(i.remaining, xlsx), used: i.usedPct.toFixed(1) });
      }
      return tabular(`presupuestos-${stamp}`, format, [{ name: "Presupuestos", rows, columns: [col("Periodo", "period"), col("Presupuesto", "budget", undefined, 24), col("Categoría", "category", undefined, 24), col("Límite", "limit", MONEY_FMT), col("Consumido", "spent", MONEY_FMT), col("Restante", "remaining", MONEY_FMT), col("Uso %", "used")] }]);
    }

    if (kind === "debts") {
      const debts = await listDebts(user.id, today);
      const summary: Row[] = debts.map((d) => ({ name: d.name, kind: DEBT_KIND_LABEL[d.kind], original: money(d.originalAmount, xlsx), outstanding: money(d.outstanding, xlsx), rate: d.annualInterestRate.toFixed(4), payment: money(d.paymentAmount, xlsx), principalPaid: money(d.principalPaid, xlsx), interestPaid: money(d.interestPaid, xlsx), payoff: d.projectedPayoff ? toISODate(d.projectedPayoff) : "" }));
      const payments: Row[] = debts.flatMap((d) => d.payments.map((p) => ({ debt: d.name, date: toISODate(p.date), principal: money(p.principal, xlsx), interest: money(p.interest, xlsx), total: money(toDecimal(p.principal).plus(p.interest), xlsx), extra: p.isExtra ? "Sí" : "No" })));
      return tabular(`deudas-${stamp}`, format, [
        { name: "Historial de pagos", rows: payments, columns: [col("Deuda", "debt", undefined, 28), col("Fecha", "date"), col("Capital", "principal", MONEY_FMT), col("Interés", "interest", MONEY_FMT), col("Total", "total", MONEY_FMT), col("Extraordinario", "extra")] },
        { name: "Deudas", rows: summary, columns: [col("Deuda", "name", undefined, 28), col("Tipo", "kind"), col("Monto original", "original", MONEY_FMT), col("Saldo pendiente", "outstanding", MONEY_FMT), col("Tasa anual %", "rate"), col("Pago", "payment", MONEY_FMT), col("Capital pagado", "principalPaid", MONEY_FMT), col("Intereses pagados", "interestPaid", MONEY_FMT), col("Liquidación estimada", "payoff")] },
      ]);
    }

    if (kind === "projection") {
      const inputs = await forecastInputs(user.id, today);
      const base = {
        start: today, horizonDays: 365, startingBalance: inputs.startingBalance,
        recurring: inputs.recurring.map((r) => ({ ...r, frequency: r.frequency as RecurrenceFrequency, startDate: parseISODate(r.startDate), endDate: r.endDate ? parseISODate(r.endDate) : null })),
        variableMonthlyIncome: inputs.variableMonthlyIncome, variableMonthlyExpense: inputs.variableMonthlyExpense,
        events: inputs.events.map((e) => ({ ...e, date: parseISODate(e.date) })),
      };
      const results = Object.fromEntries((["optimistic", "base", "pessimistic"] as const).map((k) => [k, forecastCashflow({ ...base, assumptions: SCENARIO_PRESETS[k] })]));
      const rows: Row[] = results.base.months.map((m, i) => ({ month: m.month, inflow: money(m.inflow, xlsx), outflow: money(m.outflow, xlsx), base: money(m.closing, xlsx), optimistic: money(results.optimistic.months[i].closing, xlsx), pessimistic: money(results.pessimistic.months[i].closing, xlsx) }));
      return tabular(`proyeccion-${stamp}`, format, [{ name: "Proyección 12 meses", rows, columns: [col("Mes", "month"), col("Entradas (base)", "inflow", MONEY_FMT), col("Salidas (base)", "outflow", MONEY_FMT), col("Saldo base", "base", MONEY_FMT), col("Saldo optimista", "optimistic", MONEY_FMT), col("Saldo pesimista", "pessimistic", MONEY_FMT)] }]);
    }

    return Response.json({ error: "Exportación desconocida" }, { status: 404 });
  } catch (error) {
    logger.error("export.failed", { kind, error });
    return Response.json({ error: "No se pudo generar la exportación" }, { status: 500 });
  }
}
