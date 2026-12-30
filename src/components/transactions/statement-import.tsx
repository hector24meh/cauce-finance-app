"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AlertTriangle, CheckCircle2, CreditCard, FileText, KeyRound, Landmark, Loader2, RotateCcw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { commitStatementAction } from "@/features/import/actions";
import { formatDate, formatMoney } from "@/lib/format";
import { toDecimal } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { StatementPreview, StatementRow, StatementRowType } from "@/services/statement-service";
import type { CategoryOptionDTO } from "@/types/dto";

interface AccountOption { id: string; name: string; color: string; type: string }

const TYPE_LABEL: Record<StatementRowType, string> = {
  EXPENSE: "Egreso",
  INCOME: "Ingreso",
  REFUND: "Reembolso",
  TRANSFER: "Transferencia entre mis cuentas",
  CARD_PAYMENT: "Pago de tarjeta",
};

/** Tipos posibles según el sentido del renglón y el tipo de cuenta. */
function typeOptions(row: StatementRow, isCard: boolean): StatementRowType[] {
  if (row.source === "plan") return ["EXPENSE"];
  if (row.direction === "debit") return isCard ? ["EXPENSE"] : ["EXPENSE", "TRANSFER", "CARD_PAYMENT"];
  return isCard ? ["CARD_PAYMENT", "REFUND"] : ["INCOME", "TRANSFER", "REFUND"];
}

const isTransferType = (t: StatementRowType) => t === "TRANSFER" || t === "CARD_PAYMENT";

export function StatementImport({
  accounts,
  categories,
  embedded = false,
  onImported,
  initialFiles,
}: {
  accounts: AccountOption[];
  categories: CategoryOptionDTO[];
  /** Dentro del asistente de bienvenida: sin enlaces a otras pantallas. */
  embedded?: boolean;
  onImported?: () => void;
  /** Archivos para leer de inmediato (p. ej. una foto que el escáner reconoció como estado de cuenta). */
  initialFiles?: File[];
}) {
  const [file, setFile] = useState<File | null>(null);
  // Archivos que siguen después del actual (selección o arrastre de varios PDF).
  const [queue, setQueue] = useState<File[]>([]);
  const [done, setDone] = useState(0);
  const [password, setPassword] = useState("");
  const [needsPassword, setNeedsPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [rows, setRows] = useState<StatementRow[]>([]);
  const [updates, setUpdates] = useState<Record<string, boolean>>({});
  const [result, setResult] = useState<{ created: number; confirmed: number; failures: { description: string; error: string }[] } | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !initialFiles?.length) return;
    started.current = true;
    startFiles(initialFiles);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFiles]);

  async function analyze(f: File, opts: { accountId?: string | null; pwd?: string } = {}) {
    setLoading(true);
    try {
      const body = new FormData();
      body.append("file", f);
      if (opts.pwd) body.append("password", opts.pwd);
      if (opts.accountId) body.append("accountId", opts.accountId);
      const res = await fetch("/api/import/statement", { method: "POST", body });
      const json = await res.json();
      if (!res.ok) {
        if (json.needsPassword) setNeedsPassword(true);
        throw new Error(json.error);
      }
      const p = json as StatementPreview;
      setNeedsPassword(false);
      setPreview(p);
      setRows(p.rows);
      setUpdates(Object.fromEntries(p.cardUpdates.map((u) => [u.field, u.recommended])));
      setResult(null);
    } catch (e) {
      toast.error((e as Error).message || "No se pudo leer el PDF");
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setFile(null);
    setPreview(null);
    setRows([]);
    setResult(null);
    setPassword("");
    setNeedsPassword(false);
    if (input.current) input.current.value = "";
  }

  function startFiles(list: FileList | File[]) {
    const pdfs = Array.from(list).filter((f) => f.type === "application/pdf" || f.type.startsWith("image/") || /\.(pdf|jpe?g|png|webp)$/i.test(f.name));
    if (!pdfs.length) {
      toast.error("Selecciona archivos PDF o fotos");
      return;
    }
    const [first, ...rest] = pdfs;
    reset();
    setQueue(rest);
    setFile(first);
    void analyze(first);
  }

  /** Pasa al siguiente PDF de la selección (después de importar u omitir el actual). */
  function next() {
    const [first, ...rest] = queue;
    reset();
    setQueue(rest);
    if (first) {
      setFile(first);
      void analyze(first);
    }
  }

  const s = preview?.statement;
  const isCard = s?.kind === "CREDIT_CARD";
  const account = accounts.find((a) => a.id === preview?.accountId);
  const accountChoices = accounts.filter((a) => (isCard ? a.type === "CREDIT_CARD" : a.type !== "CREDIT_CARD"));
  const update = (key: string, patch: Partial<StatementRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const counts = useMemo(() => {
    const active = rows.filter((r) => r.action !== "skip");
    const missing = active.filter((r) => r.action === "create" && (isTransferType(r.type) ? !r.otherAccountId : !r.categoryId));
    return { create: active.filter((r) => r.action === "create").length, confirm: active.filter((r) => r.action === "confirm").length, missing: missing.length };
  }, [rows]);

  function commit() {
    if (!preview || !s || !preview.accountId) return;
    start(async () => {
      const r = await commitStatementAction({
        fileHash: preview.fileHash,
        fileName: preview.fileName,
        accountId: preview.accountId,
        statement: { bank: s.bank, kind: s.kind, periodStart: s.periodStart, periodEnd: s.periodEnd, dueDate: s.dueDate, openingBalance: s.openingBalance, closingBalance: s.closingBalance, card: s.card },
        rows: rows.map((r) => ({
          action: r.action, type: r.type, date: r.date, description: r.description, detail: r.detail, amount: r.amount, direction: r.direction,
          categoryId: isTransferType(r.type) ? null : r.categoryId, subcategoryId: isTransferType(r.type) ? null : r.subcategoryId,
          otherAccountId: isTransferType(r.type) ? r.otherAccountId : null, installmentMonths: r.installmentMonths, isExtraordinary: r.isExtraordinary, matchId: r.match?.id ?? null,
        })),
        cardUpdates: preview.cardUpdates.filter((u) => updates[u.field]).map((u) => ({ field: u.field, value: u.proposed })),
      });
      if (r.ok) {
        toast.success(r.message);
        setResult(r.data);
        setDone((d) => d + 1);
        onImported?.();
      } else toast.error(r.error);
    });
  }

  if (result && s) {
    return (
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-positive/40 bg-positive/10 px-4 py-3 text-sm">
          <CheckCircle2 className="mt-0.5 size-4 text-positive" aria-hidden />
          <div className="space-y-1">
            <p className="font-medium">Estado de cuenta de {s.bank} ({formatDate(s.periodStart)} a {formatDate(s.periodEnd)}) importado</p>
            <p className="text-muted-foreground">{result.created} movimiento(s) nuevo(s){result.confirmed ? ` y ${result.confirmed} pendiente(s) confirmado(s)` : ""}. Ya se reflejan en el resumen, los presupuestos, el flujo de efectivo{isCard ? " y la tarjeta (corte, pagos y meses sin intereses)" : ""}.</p>
            {result.failures.length > 0 && <p className="text-negative">{result.failures.length} renglón(es) no se pudieron registrar: {result.failures.slice(0, 3).map((f) => `${f.description} (${f.error})`).join("; ")}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {queue.length > 0 ? (
            <Button onClick={next}>Continuar con {queue[0].name} ({queue.length} pendiente{queue.length === 1 ? "" : "s"})</Button>
          ) : (
            !embedded && <Button asChild><Link href="/">Ver resumen</Link></Button>
          )}
          {!embedded && isCard && <Button asChild variant="outline"><Link href="/tarjetas">Ver tarjeta</Link></Button>}
          {queue.length === 0 && <Button variant="outline" onClick={reset}><Upload /> Subir otro estado de cuenta</Button>}
        </div>
      </div>
    );
  }

  if (!preview || !s) {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) startFiles(e.dataTransfer.files); }}
          className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center text-sm transition-colors hover:bg-secondary/50"
        >
          {loading ? <Loader2 className="size-6 animate-spin text-muted-foreground" /> : <FileText className="size-6 text-muted-foreground" aria-hidden />}
          <span className="font-medium">{loading ? `Leyendo ${file?.name ?? "estado de cuenta"}…` : file ? file.name : "Arrastra tus estados de cuenta en PDF o haz clic para seleccionarlos"}</span>
          <span className="text-xs text-muted-foreground">Tarjeta de crédito Nu y cuentas de débito BBVA · PDF original, escaneado o foto · puedes elegir varios · máximo 10 MB cada uno. El archivo no se guarda: sólo los movimientos que confirmes.</span>
          {done > 0 && <span className="text-xs text-positive">{done} estado(s) de cuenta importado(s) en esta sesión</span>}
        </button>
        <input ref={input} type="file" multiple accept="application/pdf,.pdf,image/jpeg,image/png,image/webp" className="sr-only" aria-label="Seleccionar estado de cuenta en PDF" onChange={(e) => { if (e.target.files?.length) startFiles(e.target.files); }} />
        {!loading && file && !needsPassword && queue.length > 0 && (
          <Button variant="outline" size="sm" onClick={next}>Omitir {file.name} y seguir con {queue[0].name}</Button>
        )}
        {needsPassword && file && (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void analyze(file, { pwd: password }); }}>
            <FormRow label="Contraseña del PDF" htmlFor="pdf-password" hint="Se usa sólo para abrir el archivo; no se guarda.">
              <Input id="pdf-password" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className="w-64" />
            </FormRow>
            <Button type="submit" disabled={!password || loading}><KeyRound /> Abrir</Button>
          </form>
        )}
      </div>
    );
  }

  const plans = rows.filter((r) => r.source === "plan");
  const movements = rows.filter((r) => r.source === "movement");
  const recon = preview.reconciliation;
  // En la cuenta del estado de cuenta, cada cargo resta y cada abono suma; lo omitido ya está (o no estará) en Cauce.
  const projected = recon?.cauceBefore != null
    ? rows.filter((r) => r.action !== "skip").reduce((acc, r) => (r.direction === "credit" ? acc.plus(r.amount) : acc.minus(r.amount)), toDecimal(recon.cauceBefore)).toFixed(2)
    : null;

  return (
    <div className="space-y-6">
      {/* Encabezado del estado de cuenta */}
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {isCard ? <CreditCard className="mt-0.5 size-5 text-muted-foreground" aria-hidden /> : <Landmark className="mt-0.5 size-5 text-muted-foreground" aria-hidden />}
          <div className="min-w-0">
            <p className="font-medium">{s.product}{s.lastFour ? ` •••• ${s.lastFour}` : ""}</p>
            <p className="text-sm text-muted-foreground">{s.bank} · {s.currency} · periodo {formatDate(s.periodStart)} – {formatDate(s.periodEnd)}{s.dueDate ? ` · fecha límite de pago ${formatDate(s.dueDate)}` : ""} · {preview.fileName}</p>
          </div>
        </div>
        <div className="flex gap-1">
          {queue.length > 0 && <Button variant="ghost" size="sm" onClick={next}>Omitir este archivo ({queue.length} más)</Button>}
          <Button variant="ghost" size="sm" onClick={reset}><RotateCcw /> Elegir otro archivo</Button>
        </div>
      </div>

      {s.warnings.length === 0 ? (
        <p className="flex items-center gap-2 text-sm text-positive"><CheckCircle2 className="size-4" aria-hidden /> La lectura cuadra con los totales del banco ({formatMoney(s.reported.debits)} en cargos y {formatMoney(s.reported.credits)} en abonos).</p>
      ) : (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <div><p className="font-medium">Revisa los movimientos antes de importar</p>{s.warnings.map((w) => <p key={w} className="text-muted-foreground">{w}</p>)}</div>
        </div>
      )}

      {preview.alreadyImported && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-negative/40 bg-negative/10 px-3 py-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-negative" aria-hidden />
          <p>Este estado de cuenta ya se importó el {formatDate(preview.alreadyImported.createdAt.slice(0, 10))}. Para repetirlo, primero deshaz esa importación en «Importaciones recientes».</p>
        </div>
      )}

      {/* Cifras del banco */}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
        {(isCard && s.card
          ? [
              ["Pago para no generar intereses", s.card.noInterestPayment],
              ["Pago mínimo (con meses)", s.card.minimumPayment],
              ["Pendiente a meses", s.card.pendingInstallments],
              ["Deuda total al corte", s.closingBalance],
              ["Compras del periodo", s.card.purchases],
              ["Pagos del periodo", s.card.payments],
              ["Intereses y comisiones", toDecimal(s.card.interest).plus(s.card.fees).toFixed(2)],
              ["Límite de crédito", s.card.creditLimit],
            ]
          : [
              ["Saldo anterior", s.openingBalance],
              ["Depósitos / abonos", s.reported.credits],
              ["Retiros / cargos", s.reported.debits],
              ["Saldo final", s.closingBalance],
            ]
        ).map(([label, value]) => (
          <div key={label as string}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-medium tabular-nums">{value ? formatMoney(value) : "—"}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-4 md:grid-cols-2">
        <FormRow label={isCard ? "Tarjeta en Cauce" : "Cuenta en Cauce"} htmlFor="stmt-account" hint={account ? undefined : "Elige la cuenta a la que corresponde este estado de cuenta."}>
          <SelectField
            id="stmt-account"
            value={preview.accountId}
            onChange={(v) => file && void analyze(file, { accountId: v, pwd: password || undefined })}
            options={accountChoices.map((a) => ({ value: a.id, label: a.name, color: a.color }))}
            disabled={loading}
          />
        </FormRow>
        {recon && recon.cauceBefore !== null && (
          <div className="text-sm">
            <p className="text-xs text-muted-foreground">Conciliación al {formatDate(s.periodEnd)}</p>
            <p>Banco: <span className="font-medium tabular-nums">{formatMoney(recon.bank)}</span> · Cauce antes: <span className="tabular-nums">{formatMoney(recon.cauceBefore)}</span> · después de importar: <span className="font-medium tabular-nums">{formatMoney(projected!)}</span></p>
            {toDecimal(recon.bank).equals(projected!) ? (
              <p className="flex items-center gap-1 text-xs text-positive"><CheckCircle2 className="size-3.5" aria-hidden /> Cuadra con el saldo del banco</p>
            ) : (
              <p className="text-xs text-muted-foreground">Diferencia de {formatMoney(toDecimal(recon.bank).minus(projected!).abs().toFixed(2))}: hay movimientos de otros periodos que aún no están en Cauce, o renglones que omitiste. Los anteriores a la fecha de alta de la cuenta cuentan en ingresos y gastos, pero no cambian tu saldo actual.</p>
            )}
          </div>
        )}
      </div>

      {preview.cardUpdates.length > 0 && (
        <fieldset className="space-y-2 rounded-md border px-4 py-3">
          <legend className="px-1 text-sm font-medium">Actualizar los datos de la tarjeta con este estado de cuenta</legend>
          {preview.cardUpdates.map((u) => (
            <label key={u.field} className="flex items-center gap-2 text-sm">
              <Checkbox checked={!!updates[u.field]} onCheckedChange={(c) => setUpdates((x) => ({ ...x, [u.field]: c === true }))} />
              {u.label}: <span className="text-muted-foreground line-through">{u.current}</span> → <span className="font-medium">{u.proposed}</span>
              {!u.recommended && <span className="text-xs text-muted-foreground">(no es tu estado de cuenta más reciente)</span>}
            </label>
          ))}
        </fieldset>
      )}

      {plans.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Compras a meses ({plans.length})</h3>
          <p className="text-xs text-muted-foreground">Cada compra se registra una vez por su monto total; Cauce programa las mensualidades en la tarjeta y las incluye en tus próximos pagos y en el flujo de efectivo.</p>
          <RowsTable rows={plans} isCard={isCard} accounts={accounts} statementAccountId={preview.accountId} categories={categories} onChange={update} />
        </section>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Movimientos del periodo ({movements.length})</h3>
        <RowsTable rows={movements} isCard={isCard} accounts={accounts} statementAccountId={preview.accountId} categories={categories} onChange={update} />
      </section>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t bg-background/95 py-3 backdrop-blur">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">
          {counts.create} nuevo(s) · {counts.confirm} pendiente(s) por confirmar · {rows.length - counts.create - counts.confirm} omitido(s)
          {counts.missing > 0 && <span className="text-negative"> · faltan datos en {counts.missing}</span>}
        </p>
        <Button onClick={commit} disabled={pending || !preview.accountId || counts.missing > 0 || !!preview.alreadyImported || s.currency !== "MXN" || counts.create + counts.confirm === 0}>
          {pending ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Importar estado de cuenta
        </Button>
      </div>
    </div>
  );
}

function RowsTable({ rows, isCard, accounts, statementAccountId, categories, onChange }: {
  rows: StatementRow[];
  isCard: boolean;
  accounts: AccountOption[];
  statementAccountId: string | null;
  categories: CategoryOptionDTO[];
  onChange: (key: string, patch: Partial<StatementRow>) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-10"><span className="sr-only">Incluir</span></TableHead>
            <TableHead className="w-24">Fecha</TableHead>
            <TableHead>Descripción</TableHead>
            <TableHead className="text-right">Monto</TableHead>
            <TableHead className="w-44">Tipo</TableHead>
            <TableHead className="w-52">Categoría / cuenta</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => {
            const structural = r.skipReason !== null && r.action === "skip" && (r.kind === "installment" || !!r.match);
            const include = r.action !== "skip";
            const transfer = isTransferType(r.type);
            const pool = categories.filter((c) => c.kind === (r.type === "INCOME" ? "INCOME" : "EXPENSE"));
            const others = accounts.filter((a) => a.id !== statementAccountId && (r.type === "CARD_PAYMENT" && !isCard ? a.type === "CREDIT_CARD" : r.type === "CARD_PAYMENT" ? a.type !== "CREDIT_CARD" : true));
            return (
              <TableRow key={r.key} className={cn(!include && "opacity-60")}>
                <TableCell>
                  <Checkbox
                    aria-label={`Incluir ${r.description}`}
                    checked={include}
                    disabled={structural}
                    onCheckedChange={(c) => onChange(r.key, { action: c === true ? (r.match?.status === "PENDING" ? "confirm" : "create") : "skip" })}
                  />
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.date)}</TableCell>
                <TableCell className="max-w-[320px]">
                  <p className="truncate font-medium">{r.description}</p>
                  {r.detail && <p className="truncate text-xs text-muted-foreground">{r.detail}</p>}
                  {r.action === "confirm" && r.match && <Badge variant="outline" className="mt-1 text-positive">Confirmará «{r.match.description}» (pendiente)</Badge>}
                  {r.action === "skip" && r.skipReason && <p className="text-xs text-muted-foreground">{r.skipReason}{r.match ? `: «${r.match.description}»` : ""}</p>}
                  {r.isExtraordinary && <Badge variant="outline" className="mt-1">Extraordinario</Badge>}
                </TableCell>
                <TableCell className={cn("whitespace-nowrap text-right tabular-nums", r.direction === "credit" ? "text-positive" : "")}>{r.direction === "credit" ? "+" : "−"}{formatMoney(r.amount)}</TableCell>
                <TableCell>
                  {r.action === "create" ? (
                    <SelectField
                      id={`type-${r.key}`}
                      aria-label={`Tipo de ${r.description}`}
                      value={r.type}
                      onChange={(v) => { if (v) onChange(r.key, { type: v as StatementRowType, categoryId: null, subcategoryId: null, otherAccountId: null }); }}
                      options={typeOptions(r, isCard).map((t) => ({ value: t, label: TYPE_LABEL[t] }))}
                      disabled={r.source === "plan"}
                    />
                  ) : <span className="text-sm text-muted-foreground">{TYPE_LABEL[r.type]}</span>}
                </TableCell>
                <TableCell>
                  {r.action !== "create" ? null : transfer ? (
                    <SelectField
                      id={`acc-${r.key}`}
                      aria-label={r.direction === "debit" ? `Cuenta destino de ${r.description}` : `Cuenta origen de ${r.description}`}
                      value={r.otherAccountId}
                      placeholder={r.direction === "debit" ? "Hacia…" : "Desde…"}
                      invalid={!r.otherAccountId}
                      onChange={(v) => onChange(r.key, { otherAccountId: v })}
                      options={others.map((a) => ({ value: a.id, label: a.name, color: a.color }))}
                    />
                  ) : (
                    <SelectField
                      id={`cat-${r.key}`}
                      aria-label={`Categoría de ${r.description}`}
                      value={r.categoryId}
                      placeholder="Categoría…"
                      invalid={!r.categoryId}
                      onChange={(v) => onChange(r.key, { categoryId: v, subcategoryId: null })}
                      options={pool.map((c) => ({ value: c.id, label: c.name, color: c.color }))}
                    />
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
