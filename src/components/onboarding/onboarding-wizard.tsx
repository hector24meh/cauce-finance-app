"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CalendarCheck, CheckCircle2, FileUp, Landmark, Loader2, Mail, Plus, ShieldCheck, Sunrise, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { AccountFormDialog } from "@/components/accounts/account-form-dialog";
import { ConnectionPanel } from "@/components/email/email-inbox";
import { ChoiceCard } from "@/components/onboarding/choice-card";
import { IncomeStep, FREQUENCY_TEXT } from "@/components/onboarding/income-step";
import { PaymentsStep } from "@/components/onboarding/payments-step";
import { StatementImport } from "@/components/transactions/statement-import";
import { ACCOUNT_TYPE_LABEL } from "@/config/labels";
import { type OnboardingStep, STEP_LABEL, stepsFor } from "@/config/onboarding";
import { finishOnboardingAction, saveOnboardingStepAction } from "@/features/onboarding/actions";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { OnboardingData, OnboardingState, onboardingSummary } from "@/services/onboarding-service";

type Summary = Awaited<ReturnType<typeof onboardingSummary>>;

const STEP_INTRO: Record<OnboardingStep, { title: string; text: string }> = {
  inicio: { title: "¿Cómo deseas comenzar a administrar tus finanzas?", text: "Elige la opción que prefieras. Podrás cambiarla después desde Configuración." },
  cuentas: { title: "¿Dónde tienes tu dinero?", text: "Agrega la cuenta donde recibes tu nómina con el saldo que tiene hoy. Si usas tarjetas de crédito o efectivo, agrégalos también. Nunca te pediremos contraseñas ni números completos de tarjeta." },
  historial: { title: "Importa tus estados de cuenta", text: "Sube uno o varios PDF descargados de tu banco. Antes de guardar verás cada movimiento y podrás corregirlo." },
  ingresos: { title: "¿Con qué frecuencia recibes tu nómina?", text: "Con esto calculamos cuánto puedes gastar hasta tu próximo pago. Puedes agregar otros ingresos, como bonos o comisiones." },
  pagos: { title: "¿Tienes pagos fijos que debas realizar cada mes?", text: "Renta, mensualidades, servicios o suscripciones. Así sabrás cuánto de tu dinero ya está comprometido." },
  correo: { title: "¿Deseas sincronizar tu correo electrónico?", text: "Cauce puede detectar en tu correo las notificaciones de compras, depósitos, transferencias y pagos que te manda tu banco, para que no tengas que capturarlas." },
  resumen: { title: "Tu configuración está lista", text: "Este es el resumen de lo que nos contaste. Puedes modificarlo cuando quieras." },
};

export function OnboardingWizard({
  state,
  summary,
  today,
  timeZone,
  configured,
  initialStep,
  notice,
  returnTo = null,
}: {
  state: OnboardingState;
  summary: Summary;
  today: string;
  timeZone: string;
  configured: { GMAIL: boolean; OUTLOOK: boolean };
  initialStep: OnboardingStep;
  notice?: { kind: "ok" | "error"; text: string } | null;
  /**
   * Edición de una sola sección desde Configuración: sin pasos ni progreso; «Volver» regresa a
   * esta ruta y no se modifica el avance del asistente.
   */
  returnTo?: string | null;
}) {
  const single = !!returnTo;
  const router = useRouter();
  const [data, setData] = useState<OnboardingData>(state.data);
  const [step, setStep] = useState<OnboardingStep>(initialStep);
  const [saving, startSaving] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);
  const steps = stepsFor(data);
  const index = Math.max(steps.indexOf(step), 0);
  const total = steps.length;

  useEffect(() => {
    if (notice) (notice.kind === "ok" ? toast.success : toast.error)(notice.text);
  }, [notice]);

  // El foco pasa al título de cada paso: los lectores de pantalla anuncian el cambio.
  useEffect(() => {
    heading.current?.focus();
  }, [step]);

  function go(next: OnboardingStep, patch: OnboardingData = {}) {
    const merged = { ...data, ...patch };
    setData(merged);
    setStep(next);
    window.scrollTo({ top: 0, behavior: "smooth" });
    // Guardado automático: el paso y las respuestas quedan en tu cuenta para retomarlo después.
    startSaving(async () => {
      // Se envían todas las respuestas en pantalla (no sólo las del último clic).
      const r = await saveOnboardingStepAction(next, merged);
      if (!r.ok) toast.error(r.error);
    });
  }
  const nextStep = (patch: OnboardingData = {}) => {
    const list = stepsFor({ ...data, ...patch });
    go(list[Math.min(list.indexOf(step) + 1, list.length - 1)], patch);
  };
  const prevStep = () => go(steps[Math.max(index - 1, 0)]);

  const hasCashAccount = state.accounts.some((a) => a.type !== "CREDIT_CARD");
  const canContinue =
    step === "inicio" ? !!data.start && (data.start === "scratch" || !!data.statementConsent)
    : step === "cuentas" ? hasCashAccount
    : true;
  const intro = STEP_INTRO[step];

  return (
    <div className="mx-auto w-full max-w-3xl">
      {single && (
        <Link href={returnTo!} className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden /> Configuración
        </Link>
      )}
      {/* Progreso */}
      {!single && <div className="mb-8">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Paso {index + 1} de {total} · {STEP_LABEL[step]}</span>
          <span className="flex items-center gap-1.5">{saving ? <><Loader2 className="size-3 animate-spin" /> Guardando…</> : <><CheckCircle2 className="size-3" /> Progreso guardado</>}</span>
        </div>
        <div className="mt-2 flex gap-1" role="progressbar" aria-label="Avance de la configuración" aria-valuemin={1} aria-valuemax={total} aria-valuenow={index + 1} aria-valuetext={`Paso ${index + 1} de ${total}: ${STEP_LABEL[step]}`}>
          {steps.map((s, i) => (
            <span key={s} className={cn("h-1 flex-1 rounded-full transition-colors duration-300", i <= index ? "bg-primary" : "bg-secondary")} />
          ))}
        </div>
      </div>}

      {!single && state.wantsEmailSync && state.connections.length === 0 && step !== "correo" && step !== "resumen" && (
        <p className="mb-6 rounded-md border bg-subtle/60 px-4 py-2.5 text-sm">Pediste detectar tus compras desde tu correo: lo conectamos en el paso «Correo», en un par de minutos.</p>
      )}
      <h1 ref={heading} tabIndex={-1} className="font-heading text-[26px] leading-tight font-semibold tracking-tight outline-none sm:text-[30px]">{intro.title}</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-muted-foreground">{intro.text}</p>

      <div key={step} className="mt-8 animate-in fade-in-0 slide-in-from-bottom-1 duration-300">
        {step === "inicio" && <StartStep data={data} setData={setData} />}
        {step === "cuentas" && <AccountsStep state={state} today={today} />}
        {step === "historial" && (
          <div className="space-y-4">
            <StatementImport accounts={state.accounts} categories={state.categories} embedded onImported={() => router.refresh()} />
            {state.statements.length > 0 && (
              <ul className="space-y-1 text-sm">
                {state.statements.map((s) => (
                  <li key={s.id} className="flex items-center gap-2 text-muted-foreground"><CheckCircle2 className="size-4 text-positive" aria-hidden /> {s.bank ?? "Estado de cuenta"} · {s.account}{s.periodEnd ? ` · al ${formatDate(s.periodEnd)}` : ""} · {s.imported} movimiento(s)</li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">¿Tu banco no aparece o el PDF es una foto? Puedes empezar desde hoy y registrar movimientos a mano o con tu correo. Los estados de cuenta se pueden subir después en Movimientos › Importar.</p>
          </div>
        )}
        {step === "ingresos" && <IncomeStep state={state} today={today} />}
        {step === "pagos" && <PaymentsStep state={state} today={today} noFixedPayments={!!data.noFixedPayments} onNoFixedPayments={(v) => { setData((d) => ({ ...d, noFixedPayments: v })); startSaving(async () => { await saveOnboardingStepAction(single ? state.step : "pagos", { noFixedPayments: v }); }); }} />}
        {step === "correo" && <EmailStep state={state} configured={configured} timeZone={timeZone} />}
        {step === "resumen" && <SummaryStep summary={summary} />}
      </div>

      {/* Navegación */}
      {single ? (
        <div className="sticky bottom-0 mt-10 -mx-4 flex items-center gap-2 border-t bg-background/95 px-4 py-4 backdrop-blur sm:mx-0 sm:px-0">
          <p className="flex-1 text-xs text-muted-foreground">Los cambios se guardan al momento.</p>
          <Button asChild><Link href={returnTo!}>Volver a Configuración</Link></Button>
        </div>
      ) : (
      <div className="sticky bottom-0 mt-10 -mx-4 flex flex-wrap items-center gap-2 border-t bg-background/95 px-4 py-4 backdrop-blur sm:mx-0 sm:px-0">
        {index > 0 && step !== "resumen" && <Button variant="ghost" onClick={prevStep}><ArrowLeft /> Regresar</Button>}
        <div className="flex-1" />
        {step === "resumen" ? (
          <>
            <Button variant="outline" onClick={() => go("ingresos")}>Modificar configuración</Button>
            <Button
              disabled={saving}
              onClick={() =>
                startSaving(async () => {
                  const r = await finishOnboardingAction();
                  if (!r.ok) return void toast.error(r.error);
                  router.push("/?recorrido=1");
                })
              }
            >
              {saving && <Loader2 className="animate-spin" />} Comenzar a utilizar la aplicación
            </Button>
          </>
        ) : (
          <>
            {(step === "historial" || step === "ingresos" || step === "pagos" || step === "correo") && (
              <Button variant="ghost" onClick={() => nextStep(step === "correo" && state.connections.length === 0 ? { emailSkipped: true } : {})}>
                {step === "correo" ? "Omitir por ahora" : "Lo hago después"}
              </Button>
            )}
            <Button onClick={() => nextStep()} disabled={!canContinue || saving}>Continuar <ArrowRight /></Button>
          </>
        )}
      </div>
      )}
      {!single && step !== "resumen" && (
        <p className="mt-2 text-center text-xs text-muted-foreground">
          ¿Prefieres terminar después? <Link href="/" className="text-foreground underline underline-offset-4">Ir al inicio</Link> · tu avance queda guardado.
        </p>
      )}
    </div>
  );
}

function StartStep({ data, setData }: { data: OnboardingData; setData: (fn: (d: OnboardingData) => OnboardingData) => void }) {
  return (
    <div className="space-y-5">
      <div role="radiogroup" aria-label="Cómo deseas comenzar" className="grid gap-3 sm:grid-cols-2">
        <ChoiceCard
          icon={FileUp}
          selected={data.start === "import"}
          onSelect={() => setData((d) => ({ ...d, start: "import" }))}
          title="Importar mi historial"
          description="Sube estados de cuenta en PDF y Cauce extrae tus movimientos, ingresos y pagos que se repiten."
        />
        <ChoiceCard
          icon={Sunrise}
          selected={data.start === "scratch"}
          onSelect={() => setData((d) => ({ ...d, start: "scratch", statementConsent: false }))}
          title="Empezar desde hoy"
          description="Puedes comenzar a registrar tus finanzas desde hoy. No necesitas compartir información bancaria histórica para utilizar la aplicación."
        />
      </div>
      {data.start === "import" && (
        <div className="space-y-3 rounded-lg border bg-subtle/60 p-4 text-sm">
          <p className="flex items-center gap-2 font-medium"><ShieldCheck className="size-4 text-primary" aria-hidden /> Antes de continuar</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Por ahora se leen la tarjeta de crédito Nu y las cuentas de débito BBVA (PDF original, no escaneado).</li>
            <li>El archivo se procesa y se descarta: sólo se guardan los movimientos que tú confirmes.</li>
            <li>Si tu PDF tiene contraseña, se usa sólo para abrirlo y no se guarda.</li>
          </ul>
          <label className="flex items-start gap-2.5">
            <Checkbox checked={!!data.statementConsent} onCheckedChange={(v) => setData((d) => ({ ...d, statementConsent: v === true }))} className="mt-0.5" />
            <span>Autorizo a Cauce a leer los estados de cuenta que suba para extraer mis movimientos.</span>
          </label>
        </div>
      )}
      {data.start === "scratch" && <p className="text-sm text-muted-foreground">Podrás importar estados de cuenta en cualquier momento desde Movimientos › Importar.</p>}
    </div>
  );
}

function AccountsStep({ state, today }: { state: OnboardingState; today: string }) {
  const router = useRouter();
  const cash = state.accounts.filter((a) => a.type !== "CREDIT_CARD");
  return (
    <div className="space-y-5">
      {state.accounts.length > 0 ? (
        <ul className="divide-y rounded-lg border">
          {state.accounts.map((a) => (
            <li key={a.id} className="flex items-center gap-3 px-4 py-3">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: a.color }} aria-hidden />
              <span className="min-w-0 flex-1 text-sm font-medium">{a.name}<span className="font-normal text-muted-foreground"> · {ACCOUNT_TYPE_LABEL[a.type]}{a.institution ? ` · ${a.institution}` : ""}</span></span>
              <CheckCircle2 className="size-4 text-positive" aria-label="Agregada" />
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-lg border border-dashed p-6 text-center">
          <Wallet className="mx-auto size-6 text-muted-foreground" aria-hidden />
          <p className="mt-2 text-sm font-medium">Aún no tienes cuentas</p>
          <p className="mt-1 text-sm text-muted-foreground">Ejemplo: «Nómina BBVA», tipo Cuenta bancaria, saldo de hoy $8,500.</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <AccountFormDialog today={today} onSaved={() => router.refresh()} trigger={<Button variant={cash.length ? "outline" : "default"}><Plus /> {cash.length ? "Agregar otra cuenta o tarjeta" : "Agregar mi cuenta de nómina"}</Button>} />
      </div>
      <p className="flex items-start gap-2 text-xs text-muted-foreground"><Landmark className="mt-0.5 size-3.5 shrink-0" aria-hidden /> El saldo inicial es lo que tienes hoy. Si después importas estados de cuenta anteriores, esos movimientos llenan tu historial sin alterar el saldo de hoy.</p>
      {!cash.length && <p className="text-sm text-warning">Necesitas al menos una cuenta bancaria, digital o de efectivo para continuar.</p>}
    </div>
  );
}

function EmailStep({ state, configured, timeZone }: { state: OnboardingState; configured: { GMAIL: boolean; OUTLOOK: boolean }; timeZone: string }) {
  return (
    <div className="space-y-5">
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="rounded-lg border p-4">
          <p className="font-medium">Qué hace</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Lee sólo avisos de bancos conocidos y recibos de nómina (CFDI).</li>
            <li>Ignora promociones, ofertas de crédito y publicidad.</li>
            <li>Lo que detecta va a una bandeja para que lo confirmes, edites o descartes.</li>
          </ul>
        </div>
        <div className="rounded-lg border p-4">
          <p className="flex items-center gap-1.5 font-medium"><ShieldCheck className="size-4 text-primary" aria-hidden /> Tu seguridad</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
            <li>Inicias sesión con Google o Microsoft: nunca vemos tu contraseña.</li>
            <li>Permiso de sólo lectura: no enviamos, modificamos ni borramos correos.</li>
            <li>El acceso se guarda cifrado y lo puedes revocar cuando quieras.</li>
          </ul>
        </div>
      </div>
      <ConnectionPanel connections={state.connections} configured={configured} timeZone={timeZone} from="bienvenida" />
      <p className="flex items-start gap-2 text-xs text-muted-foreground"><Mail className="mt-0.5 size-3.5 shrink-0" aria-hidden /> ¿Usas otro proveedor (iCloud, Yahoo)? Puedes subir o pegar los correos en Movimientos › Correos bancarios.</p>
    </div>
  );
}

function Stat({ label, value, empty }: { label: string; value: React.ReactNode | null; empty: string }) {
  return (
    <div className="bg-card px-5 py-4">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1">{value === null ? <span className="text-sm text-muted-foreground">{empty}</span> : <span className="font-heading text-lg font-semibold tabular">{value}</span>}</dd>
    </div>
  );
}

function SummaryStep({ summary }: { summary: Summary }) {
  const freq = summary.salary ? FREQUENCY_TEXT[summary.salary.frequency] : null;
  return (
    <div className="space-y-5">
      <dl className="grid gap-px overflow-hidden rounded-lg border bg-border sm:grid-cols-2">
        <Stat label="Frecuencia de nómina" value={freq ? freq[0].toUpperCase() + freq.slice(1) : null} empty="Sin nómina registrada: agrégala para calcular tu ciclo." />
        <Stat label="Próxima fecha estimada de pago" value={summary.nextPayday ? formatDate(summary.nextPayday) : null} empty="Se calcula cuando registres tu nómina." />
        <Stat label="Ingreso mensual estimado" value={summary.monthlyIncome ? formatMoney(summary.monthlyIncome) : null} empty="Sin ingresos registrados." />
        <Stat label="Pagos fijos mensuales" value={summary.fixedMonthly !== null ? `${formatMoney(summary.fixedMonthly)} · ${summary.fixedCount} pago(s)` : null} empty="No registraste pagos fijos." />
        <Stat label="Comprometido antes de tu próxima nómina" value={summary.committed !== null ? formatMoney(summary.committed) : null} empty="Se calcula con tus cuentas y pagos." />
        <Stat label="Libre para gastar hoy" value={summary.free !== null ? formatMoney(summary.free) : null} empty="Agrega una cuenta para calcularlo." />
        <Stat label="Correos conectados" value={summary.connections.length ? summary.connections.map((c) => c.email).join(", ") : null} empty="Ninguno (puedes conectarlo después)." />
        <Stat label="Historial importado" value={summary.statements ? `${summary.statements} estado(s) · ${summary.importedTransactions} movimiento(s)` : null} empty="Empezaste desde hoy." />
      </dl>
      {summary.savingsCapacity && (
        <p className="flex items-start gap-2 rounded-md bg-secondary px-4 py-3 text-sm">
          <CalendarCheck className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span>Después de tus pagos fijos te quedan unos <span className="font-medium">{formatMoney(summary.savingsCapacity)}</span> al mes para gastos variables y ahorro.</span>
        </p>
      )}
      <p className="text-sm text-muted-foreground">Al entrar verás un recorrido corto por la aplicación. Puedes cerrarlo en cualquier momento y repetirlo desde «Ayuda y tutorial».</p>
    </div>
  );
}
