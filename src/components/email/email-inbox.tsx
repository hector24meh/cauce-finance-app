"use client";

import { useRef, useState, useTransition } from "react";
import { AlertTriangle, Check, ChevronDown, ClipboardPaste, Copy, History, Loader2, Mail, RefreshCw, RotateCcw, Unplug, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { disconnectEmailAction, markEmailDuplicateAction, pasteEmailAction, registerEmailAction, registerManyEmailAction, setConnectionSyncAction, setEmailStatusAction, syncEmailAction } from "@/features/email/actions";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CategoryOptionDTO } from "@/types/dto";

// ───────────── Conexiones ─────────────

export interface ConnectionDTO {
  id: string;
  provider: "GMAIL" | "OUTLOOK";
  emailAddress: string;
  status: "ACTIVE" | "ERROR";
  lastError: string | null;
  lastSyncAt: string | null;
  syncEnabled: boolean;
}

const PROVIDER_META = {
  GMAIL: { label: "Gmail", start: "/api/email/google/start", env: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"], revoke: "Se revoca el acceso en Google y se borra el token." },
  OUTLOOK: { label: "Outlook", start: "/api/email/microsoft/start", env: ["MICROSOFT_CLIENT_ID", "MICROSOFT_CLIENT_SECRET"], revoke: "Se borra el token de Cauce. Microsoft no permite revocarlo por la app: retira también el permiso en account.live.com/consent/Manage." },
} as const;

export function ConnectionPanel({
  connections,
  configured,
  timeZone,
  from,
}: {
  connections: ConnectionDTO[];
  configured: { GMAIL: boolean; OUTLOOK: boolean };
  timeZone: string;
  /** Desde el asistente de bienvenida: al autorizar se regresa a él. */
  from?: "bienvenida";
}) {
  const [pending, start] = useTransition();
  const [disconnecting, setDisconnecting] = useState<ConnectionDTO | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const startUrl = (p: keyof typeof PROVIDER_META) => `${PROVIDER_META[p].start}${from ? `?desde=${from}` : ""}`;
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); if (r.ok) toast.success(r.message); else toast.error(r.error); });
  const available = (["OUTLOOK", "GMAIL"] as const).filter((p) => configured[p]);
  if (!available.length && !connections.length) {
    return (
      <div className="space-y-2 text-sm">
        <p className="text-muted-foreground">La conexión automática no está habilitada en este servidor. Para activarla con Outlook configura <code className="rounded bg-secondary px-1">MICROSOFT_CLIENT_ID</code> y <code className="rounded bg-secondary px-1">MICROSOFT_CLIENT_SECRET</code>; con Gmail, <code className="rounded bg-secondary px-1">GOOGLE_CLIENT_ID</code> y <code className="rounded bg-secondary px-1">GOOGLE_CLIENT_SECRET</code>. Ambas requieren <code className="rounded bg-secondary px-1">EMAIL_TOKEN_KEY</code> (ver README).</p>
        <p className="text-muted-foreground">Mientras tanto puedes subir correos exportados (.eml) o pegar su contenido.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {connections.map((c) => {
        const meta = PROVIDER_META[c.provider];
        return (
          <div key={c.id} className="flex flex-wrap items-center gap-3 rounded-md border px-4 py-3">
            <Mail className="size-4 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 truncate text-sm font-medium">{c.emailAddress} <Badge variant="outline">{meta.label}</Badge></p>
              <p className={cn("text-xs", c.status === "ERROR" ? "text-negative" : "text-muted-foreground")}>
                {c.status === "ERROR" ? `${c.lastError ?? "La autorización expiró"}. Vuelve a conectar para reanudar.` : c.lastSyncAt ? `Última sincronización: ${formatDateTime(new Date(c.lastSyncAt), timeZone)}` : "Aún sin sincronizar"}
                {c.status !== "ERROR" && !c.syncEnabled && " · sincronización automática en pausa"}
              </p>
            </div>
            {c.status !== "ERROR" && (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={c.syncEnabled} disabled={pending} onCheckedChange={(v) => run(() => setConnectionSyncAction(c.id, v))} aria-label={`Sincronización automática de ${c.emailAddress}`} />
                Automática
              </label>
            )}
            {c.status === "ERROR" ? (
              <Button asChild size="sm"><a href={startUrl(c.provider)}>Volver a conectar</a></Button>
            ) : (
              <>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => syncEmailAction(c.id))}>{pending ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sincronizar</Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="outline" disabled={pending}><History /> Revisar anteriores <ChevronDown /></Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel className="max-w-64 text-xs font-normal text-muted-foreground">Busca avisos y recibos de nómina que aún no estén en Cauce. Puede tardar un par de minutos.</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={() => run(() => syncEmailAction(c.id, 90))}>Últimos 90 días</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => run(() => syncEmailAction(c.id, 365))}>Último año</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
            <Button size="sm" variant="ghost" onClick={() => setDisconnecting(c)}><Unplug /> Desconectar</Button>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        {available.map((p) => (
          <Button key={p} asChild variant={connections.length ? "outline" : "default"}>
            <a href={startUrl(p)}><Mail /> {connections.some((c) => c.provider === p) ? `Conectar otra cuenta de ${PROVIDER_META[p].label}` : `Conectar ${PROVIDER_META[p].label} (sólo lectura)`}</a>
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Cauce sólo descarga avisos de remitentes bancarios conocidos y recibos de nómina (CFDI en XML); en Outlook revisa remitente y asunto de los correos nuevos para identificarlos. Nunca envía ni modifica correos y guarda el acceso cifrado.</p>
      <ConfirmDialog
        open={!!disconnecting}
        onOpenChange={(o) => { if (!o) { setDisconnecting(null); setDeleteData(false); } }}
        title={`¿Desconectar ${disconnecting?.emailAddress}?`}
        description={
          <span className="block space-y-3">
            <span className="block">{disconnecting ? PROVIDER_META[disconnecting.provider].revoke : ""} Los movimientos que ya registraste se conservan.</span>
            <label className="flex items-start gap-2 text-foreground">
              <Checkbox checked={deleteData} onCheckedChange={(v) => setDeleteData(v === true)} className="mt-0.5" />
              <span>Borrar también los avisos descargados de esta cuenta</span>
            </label>
          </span>
        }
        confirmLabel="Desconectar"
        onConfirm={async () => { const r = await disconnectEmailAction(disconnecting!.id, deleteData); if (r.ok) toast.success(r.message); else toast.error(r.error); return r.ok; }}
      />
    </div>
  );
}

// ───────────── Carga manual ─────────────

export function UploadPanel({ today }: { today: string }) {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function upload(files: FileList) {
    setBusy(true);
    try {
      const body = new FormData();
      for (const f of Array.from(files)) body.append("files", f);
      const res = await fetch("/api/email/upload", { method: "POST", body });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const results = json.results as { status: string }[];
      const created = results.filter((r) => r.status === "created").length;
      toast.success(`${results.length} correo(s) procesado(s): ${created} movimiento(s) nuevo(s); ${results.length - created} descartado(s) o repetido(s)`);
      window.location.reload();
    } catch (e) {
      toast.error((e as Error).message || "No se pudieron procesar los correos");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" disabled={busy} onClick={() => input.current?.click()}>{busy ? <Loader2 className="animate-spin" /> : <Upload />} Subir correos (.eml)</Button>
      <input ref={input} type="file" accept=".eml,message/rfc822" multiple className="sr-only" aria-label="Seleccionar correos" onChange={(e) => { if (e.target.files?.length) void upload(e.target.files); e.target.value = ""; }} />
      <PasteDialog today={today} />
      <p className="w-full text-xs text-muted-foreground">En Gmail: abre el correo › ⋮ › “Descargar mensaje”. En Outlook: “Guardar como”. Puedes subir hasta 50 a la vez.</p>
    </div>
  );
}

function PasteDialog({ today }: { today: string }) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState({ from: "", subject: "", body: "", receivedAt: today });
  const [pending, start] = useTransition();
  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline"><ClipboardPaste /> Pegar correo</Button></DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Pegar notificación bancaria</DialogTitle>
          <DialogDescription>Copia el remitente, el asunto y el texto del correo. Se analiza igual que uno descargado.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await pasteEmailAction(values);
              if (!r.ok) return void toast.error(r.error);
              if (r.data.status === "created") { toast.success(r.message); setOpen(false); setValues({ from: "", subject: "", body: "", receivedAt: today }); }
              else toast.warning(r.message);
            });
          }}
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
            <FormRow label="Remitente" htmlFor="p-from"><Input id="p-from" type="email" placeholder="notificaciones@banco.mx" value={values.from} onChange={set("from")} required /></FormRow>
            <FormRow label="Fecha de recepción" htmlFor="p-date"><Input id="p-date" type="date" value={values.receivedAt} onChange={set("receivedAt")} /></FormRow>
          </div>
          <FormRow label="Asunto" htmlFor="p-subject"><Input id="p-subject" value={values.subject} onChange={set("subject")} /></FormRow>
          <FormRow label="Contenido" htmlFor="p-body"><Textarea id="p-body" rows={6} value={values.body} onChange={set("body")} required /></FormRow>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} Analizar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ───────────── Bandeja ─────────────

type MovementType = "EXPENSE" | "INCOME" | "TRANSFER" | "CARD_PAYMENT";
const TYPE_OPTIONS: { value: MovementType; label: string }[] = [
  { value: "EXPENSE", label: "Egreso" },
  { value: "INCOME", label: "Ingreso" },
  { value: "TRANSFER", label: "Transferencia entre mis cuentas" },
  { value: "CARD_PAYMENT", label: "Pago de tarjeta" },
];
const TYPE_HINT: Partial<Record<MovementType, string>> = {
  TRANSFER: "La contraparte parece ser tú: se registra como transferencia entre tus cuentas, no como ingreso ni gasto.",
  CARD_PAYMENT: "Es el pago de una tarjeta de crédito: reduce su deuda y no cuenta como gasto. Elige la cuenta desde la que pagaste.",
};

export interface InboxRowDTO {
  id: string;
  status: "PENDING_REVIEW" | "IMPORTED" | "IGNORED" | "UNPARSED";
  receivedAt: string;
  bank: string | null;
  fromAddress: string;
  subject: string;
  snippet: string;
  kind: MovementType;
  amount: string | null;
  date: string | null;
  description: string;
  lastFour: string | null;
  confidence: number;
  originId: string | null;
  destinationId: string | null;
  suggestedCategoryId: string | null;
  duplicates: { id: string; date: string; description: string; amount: string }[];
  transactionStatus: string | null;
}

interface Draft { type: MovementType; accountId: string | null; destinationAccountId: string | null; categoryId: string | null; description: string; amount: string; date: string }

interface AccountOption { id: string; name: string; color: string; type: string }

const isTransferType = (t: MovementType) => t === "TRANSFER" || t === "CARD_PAYMENT";

export function EmailInbox({ rows, accounts, categories }: { rows: InboxRowDTO[]; accounts: AccountOption[]; categories: CategoryOptionDTO[] }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(
      rows.map((r) => [
        r.id,
        {
          type: r.kind,
          // En ingresos y egresos la cuenta del aviso es la única cuenta; en transferencias, origen/destino según el sentido.
          accountId: isTransferType(r.kind) ? r.originId : (r.originId ?? r.destinationId),
          destinationAccountId: isTransferType(r.kind) ? r.destinationId : null,
          categoryId: r.suggestedCategoryId,
          description: r.description,
          amount: r.amount ?? "",
          date: r.date ?? r.receivedAt.slice(0, 10),
        },
      ]),
    ),
  );
  const [pending, start] = useTransition();
  const update = (id: string, patch: Partial<Draft>) => setDrafts((d) => ({ ...d, [id]: { ...d[id], ...patch } }));
  const complete = (d: Draft) =>
    !!d.accountId && /^\d+(\.\d{1,2})?$/.test(d.amount) && Number(d.amount) > 0 &&
    (isTransferType(d.type) ? !!d.destinationAccountId && d.destinationAccountId !== d.accountId : !!d.categoryId);
  const ready = (r: InboxRowDTO) => r.status === "PENDING_REVIEW" && complete(drafts[r.id]) && r.duplicates.length === 0;
  const readyRows = rows.filter(ready);
  const toPayload = (r: InboxRowDTO) => {
    const d = drafts[r.id];
    return { messageId: r.id, type: d.type, accountId: d.accountId, destinationAccountId: isTransferType(d.type) ? d.destinationAccountId : null, categoryId: isTransferType(d.type) ? null : d.categoryId, description: d.description, amount: d.amount, date: d.date };
  };
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const res = await fn(); if (res.ok) toast.success(res.message); else toast.error(res.error); });
  const options = (filter: (a: AccountOption) => boolean) => accounts.filter(filter).map((a) => ({ value: a.id, label: a.name, color: a.color }));

  if (!rows.length) return <p className="px-1 py-10 text-center text-sm text-muted-foreground">No hay notificaciones en esta vista.</p>;

  return (
    <div className="space-y-3">
      {readyRows.length > 1 && (
        <div className="flex items-center justify-between rounded-md border bg-subtle px-4 py-2.5 text-sm">
          <span>{readyRows.length} notificaciones listas (datos completos, sin duplicados)</span>
          <Button size="sm" disabled={pending} onClick={() => run(() => registerManyEmailAction(readyRows.map(toPayload)))}><Check /> Registrar las {readyRows.length}</Button>
        </div>
      )}
      <ul className="divide-y overflow-hidden rounded-lg border bg-card">
        {rows.map((r) => {
          const d = drafts[r.id];
          const editable = r.status === "PENDING_REVIEW" || r.status === "UNPARSED";
          const transfer = isTransferType(d.type);
          return (
            <li key={r.id} className="space-y-3 px-4 py-4">
              <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    {r.subject}
                    {r.bank && <Badge variant="outline">{r.bank}</Badge>}
                    {r.lastFour && <Badge variant="outline">•••• {r.lastFour}</Badge>}
                    {r.status === "PENDING_REVIEW" && <Badge variant="outline" className={r.confidence >= 80 ? "text-positive" : "text-warning"}>{r.confidence >= 80 ? "Alta confianza" : "Revisar"}</Badge>}
                    {r.status === "IMPORTED" && <Badge variant="outline" className="text-positive">Registrado{r.transactionStatus === "PENDING" ? " (pendiente)" : ""}</Badge>}
                    {r.status === "UNPARSED" && <Badge variant="outline" className="text-warning">Sin interpretar</Badge>}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{formatDate(r.receivedAt.slice(0, 10))} · {r.fromAddress} · {r.snippet}</p>
                </div>
                {r.status === "IMPORTED" ? null : r.status === "IGNORED" ? (
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setEmailStatusAction([r.id], "PENDING_REVIEW"))}><RotateCcw /> Restaurar</Button>
                ) : (
                  <div className="flex gap-1.5">
                    <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setEmailStatusAction([r.id], "IGNORED"))}><X /> Ignorar</Button>
                    <Button size="sm" disabled={pending || !complete(d)} onClick={() => run(() => registerEmailAction(toPayload(r)))}><Check /> Registrar</Button>
                  </div>
                )}
              </div>
              {editable && (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[120px_minmax(0,1.3fr)_110px_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
                  <Input aria-label="Fecha" type="date" value={d.date} onChange={(e) => update(r.id, { date: e.target.value })} />
                  <Input aria-label="Descripción" value={d.description} onChange={(e) => update(r.id, { description: e.target.value })} />
                  <Input aria-label="Monto" inputMode="decimal" className="text-right tabular" value={d.amount} onChange={(e) => update(r.id, { amount: e.target.value })} />
                  <SelectField
                    id={`dir-${r.id}`}
                    aria-label="Tipo"
                    value={d.type}
                    onChange={(v) => {
                      const next = v as MovementType;
                      const wasTransfer = isTransferType(d.type);
                      update(r.id, {
                        type: next,
                        categoryId: null,
                        // Al cambiar entre gasto/ingreso y transferencia se conserva la cuenta del aviso.
                        destinationAccountId: isTransferType(next) ? (wasTransfer ? d.destinationAccountId : null) : null,
                        accountId: next === "CARD_PAYMENT" && accounts.find((a) => a.id === d.accountId)?.type === "CREDIT_CARD" ? null : d.accountId,
                      });
                    }}
                    options={TYPE_OPTIONS}
                  />
                  {transfer ? (
                    <>
                      <SelectField id={`from-${r.id}`} aria-label="Desde" value={d.accountId} invalid={!d.accountId} placeholder="Desde" onChange={(v) => update(r.id, { accountId: v })} options={options((a) => a.type !== "CREDIT_CARD" && a.id !== d.destinationAccountId)} />
                      <SelectField id={`to-${r.id}`} aria-label="Hacia" value={d.destinationAccountId} invalid={!d.destinationAccountId} placeholder={d.type === "CARD_PAYMENT" ? "Tarjeta" : "Hacia"} onChange={(v) => update(r.id, { destinationAccountId: v })} options={options((a) => (d.type === "CARD_PAYMENT" ? a.type === "CREDIT_CARD" : a.type !== "CREDIT_CARD") && a.id !== d.accountId)} />
                    </>
                  ) : (
                    <>
                      <SelectField id={`acc-${r.id}`} aria-label="Cuenta" value={d.accountId} invalid={!d.accountId} placeholder="Cuenta" onChange={(v) => update(r.id, { accountId: v })} options={options(() => true)} />
                      <SelectField id={`cat-${r.id}`} aria-label="Categoría" value={d.categoryId} invalid={!d.categoryId} placeholder="Categoría" onChange={(v) => update(r.id, { categoryId: v })} options={categories.filter((c) => c.kind === d.type).map((c) => ({ value: c.id, label: c.name, color: c.color }))} />
                    </>
                  )}
                </div>
              )}
              {editable && (r.bank === "Nómina" && d.type === "INCOME"
                ? <p className="text-xs text-muted-foreground">Recibo de nómina timbrado ante el SAT: se registra como ingreso <span className="font-medium text-foreground">confirmado</span> por el neto pagado, con el desglose de percepciones y deducciones en las notas.</p>
                : TYPE_HINT[d.type] && <p className="text-xs text-muted-foreground">{TYPE_HINT[d.type]}</p>)}
              {r.duplicates.length > 0 && r.status === "PENDING_REVIEW" && (
                <p className="flex items-center gap-1.5 text-xs text-warning"><Copy className="size-3.5" /> Posible duplicado de “{r.duplicates[0].description}” ({formatDate(r.duplicates[0].date)}, {formatMoney(r.duplicates[0].amount)}).
                  <Button size="sm" variant="link" className="h-auto p-0 text-xs" disabled={pending} onClick={() => run(() => markEmailDuplicateAction(r.id, r.duplicates[0].id))}>Es el mismo movimiento</Button>
                  <span className="text-muted-foreground">o regístrala de todos modos.</span></p>
              )}
              {r.status === "UNPARSED" && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><AlertTriangle className="size-3.5" /> No se encontró monto o tipo de movimiento; complétalos para registrarla.</p>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
