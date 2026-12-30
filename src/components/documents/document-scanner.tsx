"use client";

import { useRef, useState } from "react";
import { AlertTriangle, Camera, CheckCircle2, FileSearch, KeyRound, Landmark, Loader2, Receipt, RotateCcw, ScanLine, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormRow } from "@/components/shared/form-row";
import { DebtFormDialog } from "@/components/debts/debt-dialogs";
import { QuickTransactionButton } from "@/components/transactions/quick-transaction-button";
import { StatementImport } from "@/components/transactions/statement-import";
import type { TransactionFormOptions } from "@/components/transactions/transaction-form-dialog";
import { DEBT_KIND_LABEL, PAYMENT_FREQUENCY_LABEL } from "@/config/labels";
import { addMonths, parseISODate, toISODate } from "@/lib/dates";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DocumentAnalysis } from "@/lib/documents";
import type { DebtInput } from "@/schemas/debt";
import type { CategoryOptionDTO } from "@/types/dto";

type ScanResult = DocumentAnalysis & { source: "text" | "ocr"; confidence: number | null; pages: number };

const FIELD_LABEL: Record<string, string> = {
  lender: "Institución", amount: "Monto del crédito", annualRate: "Tasa anual", cat: "CAT", termPeriods: "Plazo", payment: "Pago", firstPaymentDate: "Primer pago",
  startDate: "Fecha de inicio", openingFee: "Comisión por apertura", total: "Total", date: "Fecha", merchant: "Comercio",
};

/**
 * Escáner de documentos: foto con la cámara del celular o archivo (foto o PDF, digital o escaneado).
 * Cauce dice qué entendió, muestra de qué renglón salió cada dato y abre el formulario prellenado para
 * que el usuario lo confirme. Nada se registra sin esa confirmación.
 */
export function DocumentScanner({
  options,
  categories,
  today,
}: {
  options: TransactionFormOptions;
  categories: CategoryOptionDTO[];
  today: string;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [showText, setShowText] = useState(false);

  async function scan(f: File, pwd?: string) {
    setFile(f);
    setResult(null);
    setError(null);
    setShowText(false);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return f.type.startsWith("image/") ? URL.createObjectURL(f) : null;
    });
    setLoading(true);
    try {
      const body = new FormData();
      body.append("file", f);
      if (pwd) body.append("password", pwd);
      const res = await fetch("/api/documents/scan", { method: "POST", body });
      const json = await res.json();
      if (!res.ok) {
        setNeedsPassword(!!json.needsPassword);
        throw new Error(json.error);
      }
      setNeedsPassword(false);
      setResult(json as ScanResult);
    } catch (e) {
      setError((e as Error).message || "No se pudo leer el documento");
    } finally {
      setLoading(false);
    }
  }

  function reset() {
    setFile(null);
    setResult(null);
    setError(null);
    setPassword("");
    setNeedsPassword(false);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    for (const r of [camera, picker]) if (r.current) r.current.value = "";
  }

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) void scan(f);
  };

  if (!file) {
    return (
      <div className="space-y-3">
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void scan(f); }}
          className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-4 py-8 text-center"
        >
          <ScanLine className="size-6 text-muted-foreground" aria-hidden />
          <div>
            <p className="text-sm font-medium">Toma una foto o sube un documento</p>
            <p className="mt-1 text-xs text-muted-foreground">Contratos de crédito (auto, hipoteca, personal), tickets y recibos, o estados de cuenta. En español o inglés.</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button type="button" onClick={() => camera.current?.click()}><Camera /> Tomar foto</Button>
            <Button type="button" variant="outline" onClick={() => picker.current?.click()}><Upload /> Subir foto o PDF</Button>
          </div>
          <p className="text-xs text-muted-foreground">Se lee en el servidor de Cauce, sin servicios externos. La imagen no se guarda.</p>
        </div>
        <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" aria-label="Tomar foto del documento" onChange={onPick} />
        <input ref={picker} type="file" accept="application/pdf,.pdf,image/jpeg,image/png,image/webp" className="sr-only" aria-label="Seleccionar foto o PDF" onChange={onPick} />
        <ul className="grid gap-1 text-xs text-muted-foreground sm:grid-cols-3">
          <li>• Hoja completa, de frente y sin sombras.</li>
          <li>• Buena luz; evita el flash sobre papel brillante.</li>
          <li>• Una página por foto; un PDF puede tener varias.</li>
        </ul>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- vista previa local (blob:), no se sube a ningún lado */}
        {preview && <img src={preview} alt="Vista previa del documento" className="h-28 w-24 shrink-0 rounded-md border object-cover" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{file.name}</p>
          {loading && <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Leyendo el documento… puede tardar unos segundos por página.</p>}
          {result && (
            <p className="mt-1 text-sm text-muted-foreground">
              {result.source === "ocr" ? `Leído con OCR · ${result.confidence ?? 0} % de legibilidad` : "PDF digital"} · {result.pages} página(s) · {result.language === "en" ? "inglés" : "español"}
            </p>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={reset}><RotateCcw /> Otro documento</Button>
      </div>

      {error && (
        <div role="alert" className="space-y-3 rounded-md border border-negative/40 bg-negative/10 px-4 py-3 text-sm">
          <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-negative" aria-hidden /> {error}</p>
          {needsPassword && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void scan(file, password); }}>
              <FormRow label="Contraseña del PDF" htmlFor="scan-password" hint="Sólo se usa para abrirlo; no se guarda.">
                <Input id="scan-password" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} className="w-64" />
              </FormRow>
              <Button type="submit" disabled={!password || loading}><KeyRound /> Abrir</Button>
            </form>
          )}
        </div>
      )}

      {result && result.source === "ocr" && (result.confidence ?? 0) < 60 && (
        <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden /> La imagen se ve poco legible: revisa con cuidado cada dato o toma otra foto con más luz y de frente.</p>
      )}

      {result?.kind === "statement" && result.statement && (
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-sm font-medium"><CheckCircle2 className="size-4 text-positive" aria-hidden /> Estado de cuenta de {result.statement.bank} al {formatDate(result.statement.periodEnd)}</p>
          <StatementImport accounts={options.accounts} categories={categories} initialFiles={[file]} />
        </div>
      )}

      {result?.kind === "loan" && result.loan && <LoanResult result={result} options={options} today={today} />}
      {result?.kind === "receipt" && result.receipt && <ReceiptResult result={result} options={options} today={today} />}

      {result?.kind === "unknown" && (
        <div className="space-y-3 text-sm">
          <p className="flex items-start gap-2"><FileSearch className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> Leímos el texto, pero no parece un contrato de crédito, un ticket ni un estado de cuenta compatible. Puedes registrarlo a mano con el texto a la vista.</p>
          <div className="flex flex-wrap gap-2">
            <QuickTransactionButton label="Registrar como gasto" options={options} today={today} initial={{ type: "EXPENSE", description: "" }} />
            <DebtFormDialog title="Registrar deuda" accounts={options.accounts.filter((a) => a.type !== "CREDIT_CARD" && a.status === "ACTIVE")} initial={debtFrom(null, today, options)} trigger={<Button variant="outline">Registrar como deuda</Button>} />
          </div>
        </div>
      )}

      {result && result.text.length > 0 && (
        <div>
          <button type="button" className="text-xs text-muted-foreground underline underline-offset-4" onClick={() => setShowText((v) => !v)} aria-expanded={showText}>
            {showText ? "Ocultar el texto leído" : "Ver el texto leído"}
          </button>
          {showText && <pre data-sensitive className="mt-2 max-h-72 overflow-auto rounded-md border bg-subtle/60 p-3 text-xs leading-relaxed whitespace-pre-wrap">{result.text.join("\n")}</pre>}
        </div>
      )}
    </div>
  );
}

function Evidence({ items }: { items: { field: string; line: string }[] }) {
  if (!items.length) return null;
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer">De dónde salió cada dato</summary>
      <ul className="mt-2 space-y-1" data-sensitive>
        {items.map((e) => <li key={e.field}><span className="font-medium text-foreground">{FIELD_LABEL[e.field] ?? e.field}:</span> «{e.line}»</li>)}
      </ul>
    </details>
  );
}

function Fields({ rows }: { rows: [string, string | null][] }) {
  return (
    <dl className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="bg-card px-4 py-3">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className={cn("mt-0.5 text-sm", value ? "font-medium tabular" : "text-muted-foreground")} data-sensitive>{value ?? "No encontrado: captúralo"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Warnings({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <ul className="space-y-1 text-sm">
      {items.map((w) => <li key={w} className="flex items-start gap-2 text-warning"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /><span className="text-foreground">{w}</span></li>)}
    </ul>
  );
}

function debtFrom(r: ScanResult["loan"], today: string, options: TransactionFormOptions): DebtInput {
  const f = r?.fields;
  const start = f?.startDate ?? today;
  const notes = [
    f?.asset && `Bien: ${f.asset}`,
    f?.cat && `CAT ${f.cat} %`,
    f?.openingFee && `Comisión por apertura ${formatMoney(f.openingFee)}`,
    r && "Datos leídos de un documento escaneado.",
  ].filter(Boolean).join(" · ");
  return {
    name: f ? `${DEBT_KIND_LABEL[f.kind]}${f.lender ? ` ${f.lender}` : ""}`.slice(0, 80) : "",
    kind: f?.kind ?? "PERSONAL",
    lender: f?.lender ?? null,
    originalAmount: f?.amount ?? "",
    annualInterestRate: f?.annualRate ?? "",
    termPeriods: f?.termPeriods ?? 12,
    frequency: f?.frequency ?? "MONTHLY",
    startDate: start,
    firstPaymentDate: f?.firstPaymentDate && f.firstPaymentDate >= start ? f.firstPaymentDate : toISODate(addMonths(parseISODate(start), 1)),
    paymentAmount: f?.payment ?? null,
    paymentAccountId: options.accounts.find((a) => a.status === "ACTIVE" && a.type !== "CREDIT_CARD")?.id ?? null,
    notes: notes || null,
  };
}

function LoanResult({ result, options, today }: { result: ScanResult; options: TransactionFormOptions; today: string }) {
  const r = result.loan!;
  const f = r.fields;
  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-sm font-medium"><Landmark className="size-4 text-primary" aria-hidden /> {DEBT_KIND_LABEL[f.kind]}{f.lender ? ` · ${f.lender}` : ""}</p>
      <Fields
        rows={[
          ["Monto del crédito", f.amount ? formatMoney(f.amount) : null],
          ["Tasa de interés anual", f.annualRate ? `${f.annualRate} %` : null],
          ["Plazo", f.termPeriods ? `${f.termPeriods} pagos ${PAYMENT_FREQUENCY_LABEL[f.frequency].toLowerCase()}es` : null],
          ["Pago", f.payment ? formatMoney(f.payment) : null],
          ["Primer pago", f.firstPaymentDate ? formatDate(f.firstPaymentDate) : null],
          ["Fecha de inicio", f.startDate ? formatDate(f.startDate) : null],
          ...(f.cat ? [["CAT", `${f.cat} %`] as [string, string]] : []),
          ...(f.openingFee ? [["Comisión por apertura", formatMoney(f.openingFee)] as [string, string]] : []),
        ]}
      />
      <Warnings items={r.warnings} />
      <Evidence items={r.evidence} />
      <DebtFormDialog
        title="Registrar crédito leído del documento"
        accounts={options.accounts.filter((a) => a.type !== "CREDIT_CARD" && a.status === "ACTIVE")}
        initial={debtFrom(r, today, options)}
        trigger={<Button><CheckCircle2 /> Revisar y registrar la deuda</Button>}
      />
      <p className="text-xs text-muted-foreground">Al guardarla, Cauce genera su tabla de amortización, la agrega a tus próximos pagos y la descuenta de tu dinero libre cuando venza.</p>
    </div>
  );
}

function ReceiptResult({ result, options, today }: { result: ScanResult; options: TransactionFormOptions; today: string }) {
  const r = result.receipt!;
  const f = r.fields;
  const method = f.paymentMethod ?? "OTHER";
  const account = method === "CREDIT_CARD" ? options.accounts.find((a) => a.type === "CREDIT_CARD" && a.status === "ACTIVE") : method === "CASH" ? options.accounts.find((a) => a.type === "CASH" && a.status === "ACTIVE") : undefined;
  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-sm font-medium"><Receipt className="size-4 text-primary" aria-hidden /> Ticket o recibo{f.merchant ? ` · ${f.merchant}` : ""}</p>
      <Fields rows={[["Total", f.total ? formatMoney(f.total) : null], ["Fecha", f.date ? formatDate(f.date) : null], ["Comercio", f.merchant], ["Pago", f.cardLastFour ? `Tarjeta •••• ${f.cardLastFour}` : f.paymentMethod === "CASH" ? "Efectivo" : f.paymentMethod ? "Tarjeta" : null]]} />
      <Warnings items={r.warnings} />
      <Evidence items={r.evidence} />
      <QuickTransactionButton
        label={<><CheckCircle2 /> Revisar y registrar el gasto</>}
        variant="default"
        options={options}
        today={today}
        initial={{
          type: "EXPENSE",
          amount: f.total ?? "",
          date: f.date && f.date <= today ? f.date : today,
          description: f.merchant ?? "Compra",
          paymentMethod: method,
          ...(account ? { accountId: account.id } : {}),
        }}
      />
    </div>
  );
}
