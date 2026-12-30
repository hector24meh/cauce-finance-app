import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConnectionPanel, EmailInbox, UploadPanel } from "@/components/email/email-inbox";
import { Section } from "@/components/shared/kpi";
import { PageHeader } from "@/components/shared/page-header";
import { gmailConfigured, outlookConfigured } from "@/config/env";
import { getUserContext } from "@/lib/auth/context";
import { db } from "@/lib/db";
import { toISODate } from "@/lib/dates";
import { listConnections, listInbox } from "@/services/email-service";
import { getTransactionFormOptions } from "@/services/form-options-service";

export const metadata: Metadata = { title: "Notificaciones bancarias por correo" };

const TABS = { pendientes: "PENDING_REVIEW", "sin-interpretar": "UNPARSED", registradas: "IMPORTED", ignoradas: "IGNORED" } as const;

export default async function EmailPage({ searchParams }: { searchParams: Promise<{ vista?: string; conectado?: string; error?: string; bienvenida?: string }> }) {
  const { user, today } = await getUserContext();
  const sp = await searchParams;
  const view = (sp.vista && sp.vista in TABS ? sp.vista : "pendientes") as keyof typeof TABS;
  const [connections, rows, options, counts] = await Promise.all([
    listConnections(user.id),
    listInbox(user.id, TABS[view]),
    getTransactionFormOptions(user.id),
    db.emailMessage.groupBy({ by: ["status"], where: { userId: user.id }, _count: true }),
  ]);
  const count = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const errorMessages: Record<string, string> = {
    cancelado: "Cancelaste la autorización.",
    "estado-invalido": "La autorización no es válida o expiró; inténtalo de nuevo.",
    "no-configurado-gmail": "La conexión con Gmail no está configurada en el servidor.",
    "no-configurado-outlook": "La conexión con Outlook no está configurada en el servidor.",
  };
  const anyConfigured = gmailConfigured || outlookConfigured;

  return (
    <>
      <Link href="/transacciones" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Transacciones</Link>
      <PageHeader title="Notificaciones bancarias por correo" description="Cauce lee los avisos de compras, cargos y depósitos que te envía tu banco y los propone como movimientos. Nada se registra sin tu revisión." />
      {sp.bienvenida && (
        <p role="status" className="mb-4 rounded-md border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm">
          ¡Tu cuenta está activa! Pediste detectar tus compras desde tu correo. {anyConfigured ? "Conecta tu correo abajo para empezar." : "La conexión automática aún no está habilitada en este servidor; mientras tanto puedes subir o pegar las notificaciones de tu banco."}
        </p>
      )}
      {sp.conectado && <p role="status" className="mb-4 rounded-md border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm">{sp.conectado === "outlook" ? "Outlook" : "Gmail"} conectado. Se revisaron los últimos 30 días de notificaciones bancarias.</p>}
      {sp.error && <p role="alert" className="mb-4 rounded-md border border-negative/40 bg-negative/10 px-4 py-2.5 text-sm">{errorMessages[sp.error] ?? sp.error}</p>}
      <div className="space-y-6">
        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Conexión automática" description="Outlook o Gmail, con acceso de sólo lectura; sólo se procesan avisos de bancos.">
            <ConnectionPanel configured={{ GMAIL: gmailConfigured, OUTLOOK: outlookConfigured }} timeZone={user.timezone} connections={connections.map((c) => ({ id: c.id, provider: c.provider, emailAddress: c.emailAddress, status: c.status, lastError: c.lastError, lastSyncAt: c.lastSyncAt?.toISOString() ?? null, syncEnabled: c.syncEnabled }))} />
          </Section>
          <Section title="Subir o pegar correos" description="Para iCloud, Yahoo o cualquier otro correo: sube los mensajes (.eml) o pega su contenido.">
            <UploadPanel today={toISODate(today)} />
          </Section>
        </div>
        <div className="space-y-3">
          <Tabs value={view}>
            <TabsList>
              {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
                <TabsTrigger key={k} value={k} asChild>
                  <Link href={`/transacciones/correos?vista=${k}`}>{{ pendientes: "Por revisar", "sin-interpretar": "Sin interpretar", registradas: "Registradas", ignoradas: "Ignoradas" }[k]} ({count(TABS[k])})</Link>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <p className="text-xs text-muted-foreground">Al registrar, el movimiento queda como <strong>pendiente</strong>: confírmalo cuando aparezca en tu estado de cuenta (así una compra cancelada no altera tus saldos).</p>
          <EmailInbox
            key={view}
            accounts={options.accounts.filter((a) => a.status === "ACTIVE").map((a) => ({ id: a.id, name: a.name, color: a.color, type: a.type }))}
            categories={options.categories}
            rows={rows.map((r) => ({
              id: r.id, status: r.status, receivedAt: r.receivedAt.toISOString(), bank: r.bank, fromAddress: r.fromAddress, subject: r.subject, snippet: r.snippet,
              kind: r.kind, amount: r.amount?.toFixed(2) ?? null,
              date: r.date ? toISODate(r.date) : null, description: r.description, lastFour: r.lastFour, confidence: r.confidence,
              originId: r.originId, destinationId: r.destinationId, suggestedCategoryId: r.suggestedCategoryId, duplicates: r.duplicates, transactionStatus: r.transaction?.status ?? null,
            }))}
          />
        </div>
      </div>
    </>
  );
}
