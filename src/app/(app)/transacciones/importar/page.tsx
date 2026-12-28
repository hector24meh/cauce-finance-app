import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Section } from "@/components/shared/kpi";
import { PageHeader } from "@/components/shared/page-header";
import { UndoImportButton } from "@/components/transactions/import-history";
import { ImportWizard } from "@/components/transactions/import-wizard";
import { getUserContext } from "@/lib/auth/context";
import { formatDateTime } from "@/lib/format";
import { getTransactionFormOptions } from "@/services/form-options-service";
import { listImportBatches } from "@/services/import-service";

export const metadata: Metadata = { title: "Importar movimientos" };

export default async function ImportPage() {
  const { user } = await getUserContext();
  const [options, batches] = await Promise.all([getTransactionFormOptions(user.id), listImportBatches(user.id)]);
  return (
    <>
      <Link href="/transacciones" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Transacciones</Link>
      <PageHeader title="Importar estado de cuenta" description="Sube un CSV o Excel de tu banco. Nada se guarda hasta que confirmes; los duplicados se detectan contra tus movimientos existentes." />
      <div className="space-y-6">
        <Section title="Asistente de importación">
          <ImportWizard accounts={options.accounts.filter((a) => a.status === "ACTIVE")} categories={options.categories} />
        </Section>
        {batches.length > 0 && (
          <Section title="Importaciones recientes">
            <ul className="divide-y">
              {batches.map((b) => (
                <li key={b.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{b.fileName}</span><span className="text-xs text-muted-foreground">{b.account.name} · {formatDateTime(b.createdAt, user.timezone)} · {b._count.transactions} de {b.rowCount} filas vigentes</span></span>
                  {b._count.transactions > 0 && <UndoImportButton batchId={b.id} />}
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}
