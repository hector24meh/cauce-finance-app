import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Section } from "@/components/shared/kpi";
import { PageHeader } from "@/components/shared/page-header";
import { UndoImportButton } from "@/components/transactions/import-history";
import { ImportWizard } from "@/components/transactions/import-wizard";
import { StatementImport } from "@/components/transactions/statement-import";
import { DocumentScanner } from "@/components/documents/document-scanner";
import { toISODate } from "@/lib/dates";
import { getUserContext } from "@/lib/auth/context";
import { formatDate, formatDateTime } from "@/lib/format";
import { getTransactionFormOptions } from "@/services/form-options-service";
import { listImportBatches } from "@/services/import-service";

export const metadata: Metadata = { title: "Importar movimientos" };

export default async function ImportPage() {
  const { user, today } = await getUserContext();
  const [options, batches] = await Promise.all([getTransactionFormOptions(user.id), listImportBatches(user.id)]);
  return (
    <>
      <Link href="/transacciones" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Movimientos</Link>
      <PageHeader title="Importar estado de cuenta" description="Sube el PDF de tu estado de cuenta, una foto o escaneo de un documento, o un CSV/Excel de tu banco. Nada se guarda hasta que confirmes; lo que ya llegó por correo o registraste a mano se reconoce y no se duplica." />
      <div className="space-y-6">
        <div id="documento" className="scroll-mt-20">
          <Section title="Foto o documento escaneado" description="Contrato de un crédito, ticket de compra o estado de cuenta impreso: tómale foto y Cauce lo interpreta para registrarlo.">
            <DocumentScanner options={options} categories={options.categories} today={toISODate(today)} />
          </Section>
        </div>
        <Section title="Estado de cuenta en PDF" description="Desglosa compras, pagos, depósitos y compras a meses, y actualiza tus tableros al confirmar. También acepta fotos o PDF escaneados.">
          <StatementImport accounts={options.accounts.filter((a) => a.status === "ACTIVE")} categories={options.categories} />
        </Section>
        <Section title="CSV o Excel">
          <ImportWizard accounts={options.accounts.filter((a) => a.status === "ACTIVE")} categories={options.categories} />
        </Section>
        {batches.length > 0 && (
          <Section title="Importaciones recientes">
            <ul className="divide-y">
              {batches.map((b) => (
                <li key={b.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{b.fileName}</span><span className="text-xs text-muted-foreground">{b.kind === "STATEMENT" && b.periodStart && b.periodEnd ? `Estado de cuenta ${b.bank ?? ""} ${formatDate(b.periodStart)} – ${formatDate(b.periodEnd)} · ` : ""}{b.account.name} · {formatDateTime(b.createdAt, user.timezone)} · {b._count.transactions} movimiento(s) vigentes{b.confirmedTransactionIds.length ? ` · ${b.confirmedTransactionIds.length} confirmado(s)` : ""}</span></span>
                  {(b._count.transactions > 0 || b.kind === "STATEMENT") && <UndoImportButton batchId={b.id} />}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}
