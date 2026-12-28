import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { ACCOUNT_TYPE_LABEL } from "@/config/labels";
import type { ScoreResult } from "@/lib/finance/health-score";
import { formatDate, formatMoney as baseMoney, formatPercent as basePercent } from "@/lib/format";

// Helvetica (WinAnsi) no incluye el signo "−" (U+2212); en el PDF se usa el guion ASCII.
const ascii = (v: string) => v.replace(/\u2212/g, "-");
const formatMoney = (...a: Parameters<typeof baseMoney>) => ascii(baseMoney(...a));
const formatPercent = (...a: Parameters<typeof basePercent>) => ascii(basePercent(...a));
import type { MonthlyReport } from "@/services/report-service";

/** PDF del reporte mensual (renderizado en servidor con @react-pdf/renderer). */

const INK = "#1D1F23";
const MUTED = "#6B7079";
const RULE = "#E4E2DC";
const ACCENT = "#1F6F5C";
const NEG = "#B4463C";

const s = StyleSheet.create({
  page: { padding: 40, fontSize: 9, color: INK, fontFamily: "Helvetica" },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderBottomWidth: 1, borderBottomColor: RULE, paddingBottom: 10, marginBottom: 16 },
  brand: { fontSize: 14, fontFamily: "Helvetica-Bold", color: ACCENT },
  title: { fontSize: 18, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  muted: { color: MUTED },
  section: { marginBottom: 16 },
  h2: { fontSize: 11, fontFamily: "Helvetica-Bold", marginBottom: 6 },
  kpis: { flexDirection: "row", borderWidth: 1, borderColor: RULE, borderRadius: 3, marginBottom: 16 },
  kpi: { flex: 1, padding: 8, borderRightWidth: 1, borderRightColor: RULE },
  kpiLabel: { color: MUTED, fontSize: 8, marginBottom: 3 },
  kpiValue: { fontSize: 12, fontFamily: "Helvetica-Bold" },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: RULE, paddingVertical: 4 },
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: INK, paddingBottom: 3, marginBottom: 2, fontFamily: "Helvetica-Bold" },
  right: { textAlign: "right" },
  footer: { position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", color: MUTED, fontSize: 7 },
});

function Kpi({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={s.kpi}>
      <Text style={s.kpiLabel}>{label}</Text>
      <Text style={[s.kpiValue, color ? { color } : {}]}>{value}</Text>
    </View>
  );
}

function TableRows({ columns, widths, rows }: { columns: string[]; widths: number[]; rows: string[][] }) {
  return (
    <View>
      <View style={s.th}>{columns.map((c, i) => <Text key={c} style={[{ width: `${widths[i]}%` }, i > 0 ? s.right : {}]}>{c}</Text>)}</View>
      {rows.map((r, j) => (
        <View key={j} style={s.row} wrap={false}>{r.map((c, i) => <Text key={i} style={[{ width: `${widths[i]}%` }, i > 0 ? s.right : {}]}>{c}</Text>)}</View>
      ))}
    </View>
  );
}

export function ReportPdf({ report, userName, generatedAt, health }: { report: MonthlyReport; userName: string; generatedAt: string; health?: ScoreResult }) {
  return (
    <Document title={`Reporte ${report.label} · Cauce`} author="Cauce">
      <Page size="LETTER" style={s.page}>
        <View style={s.header}>
          <View>
            <Text style={s.title}>Reporte financiero · {report.label}</Text>
            <Text style={s.muted}>{userName} · del {formatDate(report.period.start)} al {formatDate(report.period.end)}</Text>
          </View>
          <Text style={s.brand}>Cauce</Text>
        </View>

        <View style={s.kpis}>
          <Kpi label="Ingresos" value={formatMoney(report.income)} />
          <Kpi label="Gastos" value={formatMoney(report.expense)} />
          <Kpi label="Balance" value={formatMoney(report.balance, { signed: true })} color={report.balance.isNegative() ? NEG : ACCENT} />
          <Kpi label="Tasa de ahorro" value={formatPercent(report.savingsRate)} />
          <Kpi label="Patrimonio neto" value={formatMoney(report.sheet.netWorth)} />
        </View>
        <Text style={[s.muted, { marginTop: -10, marginBottom: 14 }]}>
          Mes anterior ({report.previous.label}): ingresos {formatMoney(report.previous.income)}, gastos {formatMoney(report.previous.expense)}. Transferencias, pagos de tarjeta y abonos a capital no se cuentan como gasto.
        </Text>

        <View style={s.section}>
          <Text style={s.h2}>Gasto por categoría {report.budgetTotal ? "vs. presupuesto" : ""}</Text>
          <TableRows
            columns={["Categoría", "Gastado", "Presupuesto", "Uso", "Participación"]}
            widths={[36, 16, 16, 14, 18]}
            rows={report.categories.map((c) => [c.name, formatMoney(c.spent), c.limit ? formatMoney(c.limit) : "—", c.usedPct ? formatPercent(c.usedPct, { digits: 0 }) : "—", formatPercent(c.share)])}
          />
        </View>

        <View style={s.section}>
          <Text style={s.h2}>Mayores gastos del mes</Text>
          <TableRows
            columns={["Descripción", "Fecha", "Categoría", "Monto"]}
            widths={[44, 16, 22, 18]}
            rows={report.topExpenses.map((t) => [t.description, formatDate(t.date), t.category?.name ?? "—", formatMoney(t.amount)])}
          />
        </View>

        <View style={s.section} break>
          <Text style={s.h2}>Balance general al {formatDate(report.period.asOf)}</Text>
          <TableRows
            columns={["Cuenta", "Tipo", "Saldo"]}
            widths={[50, 25, 25]}
            rows={[
              ...report.accounts.map((a) => [a.name, ACCOUNT_TYPE_LABEL[a.type], formatMoney(a.balance)]),
              ["Activos totales", "", formatMoney(report.sheet.totalAssets)],
              ["Pasivos totales (tarjetas y préstamos)", "", formatMoney(report.sheet.totalLiabilities)],
              ["Patrimonio neto", "", formatMoney(report.sheet.netWorth)],
            ]}
          />
        </View>

        {report.debts.length > 0 && (
          <View style={s.section}>
            <Text style={s.h2}>Deudas</Text>
            <TableRows columns={["Deuda", "Saldo pendiente", "Pago", "Tasa", "Liquidación"]} widths={[34, 18, 16, 12, 20]}
              rows={report.debts.map((d) => [d.name, formatMoney(d.outstanding), formatMoney(d.payment), `${d.rate.toFixed(2)}%`, d.payoff ? formatDate(d.payoff) : "Liquidada"])} />
          </View>
        )}

        {report.goals.length > 0 && (
          <View style={s.section}>
            <Text style={s.h2}>Metas de ahorro</Text>
            <TableRows columns={["Meta", "Acumulado", "Objetivo", "Avance", "Fecha objetivo"]} widths={[34, 18, 18, 12, 18]}
              rows={report.goals.map((g) => [g.name, formatMoney(g.accumulated), formatMoney(g.target), formatPercent(g.progress, { digits: 0 }), formatDate(g.targetDate)])} />
          </View>
        )}

        {health && health.score !== null && (
          <View style={s.section} wrap={false}>
            <Text style={s.h2}>Financial Health Score: {health.score}/100</Text>
            {health.recommendations.map((r) => <Text key={r} style={{ marginBottom: 3 }}>• {r}</Text>)}
            <Text style={[s.muted, { marginTop: 4 }]}>Indicador interno de Cauce; no es una calificación crediticia.</Text>
          </View>
        )}

        <View style={s.footer} fixed>
          <Text>Generado el {generatedAt} · Cifras en MXN</Text>
          <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
