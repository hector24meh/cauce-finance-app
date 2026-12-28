import type { Metadata } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Skeleton } from "@/components/ui/skeleton";
import { Kpi, KpiStrip, Section } from "@/components/shared/kpi";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { getUserContext } from "@/lib/auth/context";
import { toISODate } from "@/lib/dates";
import { toDecimal } from "@/lib/money";
import { simulationBaseline } from "@/services/simulation-service";

const FinancialSimulator = dynamic(() => import("@/components/forecasts/financial-simulator").then((m) => m.FinancialSimulator), { loading: () => <Skeleton className="h-[520px] w-full rounded-lg" /> });

export const metadata: Metadata = { title: "Proyecciones" };

export default async function ProjectionsPage() {
  const { user, today } = await getUserContext();
  const base = await simulationBaseline(user.id, today);
  const saving = toDecimal(base.monthlyIncome).minus(base.monthlyExpense).minus(base.monthlyPrincipal);
  return (
    <>
      <PageHeader
        title="Proyecciones y simulador"
        description={<>Responde preguntas de “¿qué pasaría si…?” con tus promedios reales. Para la liquidez día a día, usa <Link href="/flujo" className="text-foreground underline underline-offset-4">Flujo de efectivo</Link>.</>}
      />
      <KpiStrip className="mb-6">
        <Kpi label="Ingreso regular promedio" value={<Money value={base.monthlyIncome} />} hint={`Últimos ${base.months} meses, sin extraordinarios`} />
        <Kpi label="Gasto promedio" value={<Money value={base.monthlyExpense} />} hint="Incluye intereses de deudas" />
        <Kpi label="Capital pagado a deudas" value={<Money value={base.monthlyPrincipal} />} hint="Promedio mensual" />
        <Kpi label="Ahorro mensual disponible" value={<Money value={saving.toFixed(2)} tone="auto" />} formula="Ingreso regular − gasto − capital de deudas" />
      </KpiStrip>
      <Section title="Simulador financiero" description="Los resultados se recalculan al mover cualquier supuesto.">
        <FinancialSimulator base={base} today={toISODate(today)} />
      </Section>
    </>
  );
}
