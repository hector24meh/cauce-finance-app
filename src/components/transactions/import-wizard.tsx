"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Copy, FileSpreadsheet, Loader2, Undo2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { analyzeImportAction, commitImportAction, undoImportAction } from "@/features/import/actions";
import { formatDate, formatMoney } from "@/lib/format";
import { type ColumnMapping, guessMapping } from "@/lib/import";
import { sumBy } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { AnalyzedRow, ImportRowType } from "@/services/import-service";
import type { CategoryOptionDTO } from "@/types/dto";

const STEPS = ["Archivo", "Columnas", "Revisión", "Confirmar", "Resultado"];

interface Parsed { fileName: string; headers: string[]; rows: string[][] }
interface ReviewRow extends AnalyzedRow { include: boolean }

export function ImportWizard({ accounts, categories }: { accounts: { id: string; name: string; color: string; type: string }[]; categories: CategoryOptionDTO[] }) {
  const [step, setStep] = useState(0);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [accountId, setAccountId] = useState<string | null>(accounts[0]?.id ?? null);
  const [mapping, setMapping] = useState<ColumnMapping>({ date: 0, description: 1, amountMode: "signed", amount: 2, dateFormat: "auto", sign: "negative_is_expense", category: null, notes: null });
  const [review, setReview] = useState<ReviewRow[]>([]);
  const [result, setResult] = useState<{ batchId: string; imported: number; skipped: number; failures: { row: number; error: string }[] } | null>(null);
  const [pending, start] = useTransition();
  const [uploading, setUploading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const account = accounts.find((a) => a.id === accountId);

  async function upload(file: File) {
    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const res = await fetch("/api/import/parse", { method: "POST", body });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "No se pudo leer el archivo");
      setParsed(json);
      const guess = guessMapping(json.headers);
      setMapping((m) => ({ ...m, ...Object.fromEntries(Object.entries(guess).filter(([, v]) => v !== undefined && v !== -1)) }));
      if (account?.type === "CREDIT_CARD") setMapping((m) => ({ ...m, sign: "positive_is_expense" }));
      setStep(1);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  function analyze() {
    if (!parsed || !accountId) return;
    start(async () => {
      const r = await analyzeImportAction({ accountId, mapping, rows: parsed.rows });
      if (!r.ok) return void toast.error(r.error);
      setReview(r.data.map((row) => ({ ...row, include: row.type !== "SKIP" })));
      setStep(2);
    });
  }

  const ready = review.filter((r) => r.include && r.type !== "SKIP" && r.categoryId && r.date && r.amount && !r.errors.length);
  const missingCategory = review.filter((r) => r.include && r.type !== "SKIP" && !r.categoryId).length;
  const stats = useMemo(() => ({
    errors: review.filter((r) => r.errors.length).length,
    duplicates: review.filter((r) => r.duplicateOf || r.duplicateInFile !== null).length,
    suggested: review.filter((r) => r.categorySource).length,
  }), [review]);

  function commit() {
    if (!parsed || !accountId) return;
    start(async () => {
      const r = await commitImportAction({
        accountId,
        fileName: parsed.fileName,
        totalRows: review.length,
        rows: ready.map((x) => ({ date: x.date!, description: x.description, amount: x.amount!, type: x.type as "EXPENSE" | "INCOME" | "REFUND", categoryId: x.categoryId!, notes: x.notes })),
      });
      if (!r.ok) return void toast.error(r.error);
      setResult(r.data);
      setStep(4);
    });
  }

  const update = (index: number, patch: Partial<ReviewRow>) => setReview((rows) => rows.map((r) => (r.index === index ? { ...r, ...patch } : r)));
  const colOptions = parsed?.headers.map((h, i) => ({ value: String(i), label: h })) ?? [];
  const col = (key: keyof ColumnMapping, label: string, optional = false) => (
    <FormRow label={label} htmlFor={`map-${key}`} optional={optional}>
      <SelectField id={`map-${key}`} value={mapping[key] === undefined || mapping[key] === null ? null : String(mapping[key])} onChange={(v) => setMapping((m) => ({ ...m, [key]: v === null ? null : Number(v) }))} options={colOptions} noneLabel={optional ? "No usar" : undefined} />
    </FormRow>
  );

  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap gap-2 text-sm" aria-label="Pasos de importación">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined} className={cn("flex items-center gap-2 rounded-full border px-3 py-1", i === step ? "border-primary bg-primary/5 font-medium" : i < step ? "text-foreground" : "text-muted-foreground")}>
            <span className={cn("flex size-5 items-center justify-center rounded-full text-[11px] tabular", i < step ? "bg-primary text-primary-foreground" : "bg-secondary")}>{i < step ? "✓" : i + 1}</span>
            {s}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div className="space-y-5">
          <div className="max-w-sm">
            <FormRow label="Cuenta destino" htmlFor="imp-account" hint="Los movimientos se registrarán en esta cuenta.">
              <SelectField id="imp-account" value={accountId} onChange={setAccountId} options={accounts.map((a) => ({ value: a.id, label: a.name, color: a.color }))} />
            </FormRow>
          </div>
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void upload(f); }}
            disabled={uploading || !accountId}
            className="flex w-full flex-col items-center justify-center gap-3 rounded-lg border border-dashed bg-subtle px-6 py-14 text-center transition hover:bg-accent disabled:opacity-60"
          >
            {uploading ? <Loader2 className="size-6 animate-spin text-muted-foreground" /> : <Upload className="size-6 text-muted-foreground" />}
            <span className="font-medium">Arrastra tu estado de cuenta o haz clic para seleccionarlo</span>
            <span className="text-sm text-muted-foreground">CSV o Excel (.xlsx) · máximo 5 MB y 5,000 filas</span>
          </button>
          <input ref={input} type="file" accept=".csv,.txt,.xlsx" className="sr-only" aria-label="Seleccionar archivo" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
        </div>
      )}

      {step === 1 && parsed && (
        <div className="space-y-5">
          <p className="flex items-center gap-2 text-sm"><FileSpreadsheet className="size-4 text-muted-foreground" /> {parsed.fileName} · {parsed.rows.length} filas · cuenta {account?.name}</p>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader><TableRow className="hover:bg-transparent">{parsed.headers.map((h, i) => <TableHead key={i} className="whitespace-nowrap">{h}</TableHead>)}</TableRow></TableHeader>
              <TableBody>{parsed.rows.slice(0, 5).map((r, i) => <TableRow key={i}>{r.map((c, j) => <TableCell key={j} className="max-w-[220px] truncate text-muted-foreground">{c}</TableCell>)}</TableRow>)}</TableBody>
            </Table>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {col("date", "Columna de fecha")}
            {col("description", "Columna de descripción")}
            <FormRow label="Formato de fecha" htmlFor="map-df">
              <SelectField id="map-df" value={mapping.dateFormat} onChange={(v) => setMapping((m) => ({ ...m, dateFormat: v as ColumnMapping["dateFormat"] }))} options={[{ value: "auto", label: "Automático (día/mes)" }, { value: "DMY", label: "Día/Mes/Año" }, { value: "MDY", label: "Mes/Día/Año" }, { value: "YMD", label: "Año-Mes-Día" }]} />
            </FormRow>
            <FormRow label="Montos" htmlFor="map-mode">
              <SelectField id="map-mode" value={mapping.amountMode} onChange={(v) => setMapping((m) => ({ ...m, amountMode: v as ColumnMapping["amountMode"] }))} options={[{ value: "signed", label: "Una columna con signo" }, { value: "split", label: "Columnas de cargo y abono" }]} />
            </FormRow>
            {mapping.amountMode === "signed" ? (
              <>
                {col("amount", "Columna de monto")}
                <FormRow label="Los cargos aparecen como" htmlFor="map-sign">
                  <SelectField id="map-sign" value={mapping.sign} onChange={(v) => setMapping((m) => ({ ...m, sign: v as ColumnMapping["sign"] }))} options={[{ value: "negative_is_expense", label: "Negativos (banco)" }, { value: "positive_is_expense", label: "Positivos (tarjeta)" }]} />
                </FormRow>
              </>
            ) : (
              <>{col("debit", "Columna de cargos")}{col("credit", "Columna de abonos")}</>
            )}
            {col("category", "Columna de categoría", true)}
            {col("notes", "Columna de notas", true)}
          </div>
          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(0)}><ArrowLeft /> Cambiar archivo</Button>
            <Button onClick={analyze} disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <ArrowRight />} Validar</Button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="outline">{review.length} filas</Badge>
            <Badge variant="outline" className={stats.errors ? "text-negative" : ""}>{stats.errors} con errores</Badge>
            <Badge variant="outline" className={stats.duplicates ? "text-warning" : ""}>{stats.duplicates} posibles duplicados</Badge>
            <Badge variant="outline">{stats.suggested} categorías sugeridas</Badge>
          </div>
          <p className="text-sm text-muted-foreground">Las filas con errores o duplicadas se omiten por defecto; puedes incluir un duplicado si estás seguro. {account?.type === "CREDIT_CARD" && "En tarjetas, los abonos suelen ser pagos desde otra cuenta y se omiten; márcalos como reembolso si fueron devoluciones."}</p>
          <div className="max-h-[560px] overflow-auto rounded-md border">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-10"><span className="sr-only">Incluir</span></TableHead>
                  <TableHead>Fecha</TableHead><TableHead>Descripción</TableHead><TableHead className="text-right">Monto</TableHead><TableHead className="w-[140px]">Tipo</TableHead><TableHead className="w-[200px]">Categoría</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {review.map((r) => {
                  const kind = r.type === "INCOME" ? "INCOME" : "EXPENSE";
                  const blocked = r.errors.length > 0;
                  return (
                    <TableRow key={r.index} className={cn(!r.include && "opacity-55")}>
                      <TableCell><Checkbox checked={r.include} disabled={blocked} onCheckedChange={(c) => update(r.index, { include: c === true, type: c === true && r.type === "SKIP" ? "EXPENSE" : r.type })} aria-label={`Incluir fila ${r.index + 1}`} /></TableCell>
                      <TableCell className="whitespace-nowrap tabular">{r.date ? formatDate(r.date) : "—"}</TableCell>
                      <TableCell className="max-w-[320px]">
                        <span className="block truncate">{r.description || "—"}</span>
                        {r.errors.length > 0 && <span className="flex items-center gap-1 text-xs text-negative"><AlertTriangle className="size-3" />{r.errors.join(" · ")}</span>}
                        {r.duplicateOf && <span className="flex items-center gap-1 text-xs text-warning"><Copy className="size-3" />Ya existe: {r.duplicateOf.description} ({formatDate(r.duplicateOf.date)})</span>}
                        {r.duplicateInFile !== null && <span className="flex items-center gap-1 text-xs text-warning"><Copy className="size-3" />Repetida en el archivo (fila {r.duplicateInFile + 1})</span>}
                      </TableCell>
                      <TableCell className="text-right tabular">{r.amount ? formatMoney(r.amount) : "—"}</TableCell>
                      <TableCell>
                        <SelectField id={`t-${r.index}`} aria-label="Tipo" value={r.type} disabled={blocked} onChange={(v) => update(r.index, { type: v as ImportRowType, include: v !== "SKIP", categoryId: (v === "INCOME") !== (r.type === "INCOME") ? null : r.categoryId })}
                          options={[{ value: "EXPENSE", label: "Egreso" }, { value: "INCOME", label: "Ingreso" }, { value: "REFUND", label: "Reembolso" }, { value: "SKIP", label: "Omitir" }]} />
                      </TableCell>
                      <TableCell>
                        {r.type !== "SKIP" && (
                          <SelectField id={`c-${r.index}`} aria-label="Categoría" value={r.categoryId} invalid={r.include && !r.categoryId} onChange={(v) => update(r.index, { categoryId: v, categorySource: null })} placeholder="Elegir"
                            options={categories.filter((c) => c.kind === kind).map((c) => ({ value: c.id, label: c.name, color: c.color }))} />
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between gap-3">
            <Button variant="outline" onClick={() => setStep(1)}><ArrowLeft /> Columnas</Button>
            <div className="flex items-center gap-3">
              {missingCategory > 0 && <span className="text-sm text-warning">{missingCategory} fila(s) sin categoría</span>}
              <Button onClick={() => setStep(3)} disabled={ready.length === 0 || missingCategory > 0}>Continuar <ArrowRight /></Button>
            </div>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="max-w-lg space-y-5">
          <dl className="divide-y rounded-md border text-sm">
            <div className="flex justify-between px-4 py-2.5"><dt className="text-muted-foreground">Cuenta</dt><dd>{account?.name}</dd></div>
            <div className="flex justify-between px-4 py-2.5"><dt className="text-muted-foreground">Movimientos a importar</dt><dd className="tabular">{ready.length} de {review.length}</dd></div>
            <div className="flex justify-between px-4 py-2.5"><dt className="text-muted-foreground">Egresos</dt><dd className="tabular">{formatMoney(sumBy(ready.filter((r) => r.type === "EXPENSE"), (r) => r.amount))}</dd></div>
            <div className="flex justify-between px-4 py-2.5"><dt className="text-muted-foreground">Ingresos y reembolsos</dt><dd className="tabular">{formatMoney(sumBy(ready.filter((r) => r.type !== "EXPENSE"), (r) => r.amount))}</dd></div>
          </dl>
          <p className="text-sm text-muted-foreground">Se registrarán como confirmados. Podrás revertir toda la importación desde esta misma página.</p>
          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(2)}><ArrowLeft /> Revisar</Button>
            <Button onClick={commit} disabled={pending}>{pending && <Loader2 className="animate-spin" />} Importar {ready.length} movimientos</Button>
          </div>
        </div>
      )}

      {step === 4 && result && (
        <div className="max-w-lg space-y-5">
          <p className="flex items-center gap-2 text-lg font-medium"><CheckCircle2 className="size-5 text-positive" /> Importación completada</p>
          <dl className="divide-y rounded-md border text-sm">
            <div className="flex justify-between px-4 py-2.5"><dt className="text-muted-foreground">Importados</dt><dd className="tabular">{result.imported}</dd></div>
            <div className="flex justify-between px-4 py-2.5"><dt className="text-muted-foreground">Omitidos</dt><dd className="tabular">{result.skipped}</dd></div>
          </dl>
          {result.failures.length > 0 && <ul className="text-sm text-negative">{result.failures.map((f) => <li key={f.row}>Fila {f.row}: {f.error}</li>)}</ul>}
          <div className="flex flex-wrap gap-2">
            <Button asChild><Link href="/transacciones">Ver transacciones</Link></Button>
            <Button variant="outline" disabled={pending} onClick={() => start(async () => { const r = await undoImportAction(result.batchId); if (r.ok) { toast.success(r.message); setStep(0); setResult(null); setParsed(null); } else toast.error(r.error); })}>
              <Undo2 /> Deshacer importación
            </Button>
            <Button variant="ghost" onClick={() => { setStep(0); setParsed(null); setResult(null); }}>Importar otro archivo</Button>
          </div>
        </div>
      )}
    </div>
  );
}
