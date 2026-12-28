"use client";

import { useEffect, useState, useTransition } from "react";
import { Loader2, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormRow } from "@/components/shared/form-row";
import { logoutAction, resendVerificationAction, verifyEmailAction } from "@/features/auth/actions";

export function VerifyEmailForm({ email, wantsEmailSync, devNotice }: { email: string; wantsEmailSync: boolean; devNotice: "console" | "outbox" | null }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(60);
  const [pending, start] = useTransition();
  const [resending, startResend] = useTransition();

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const submit = (value: string) =>
    start(async () => {
      setError(null);
      const r = await verifyEmailAction({ code: value });
      if (r && !r.ok) setError(r.fieldErrors?.code?.[0] ?? r.error);
    });

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <div className="flex size-10 items-center justify-center rounded-full bg-primary/10"><MailCheck className="size-5 text-primary" aria-hidden /></div>
        <h1 className="text-2xl font-semibold">Activa tu cuenta</h1>
        <p className="text-sm text-muted-foreground">Enviamos un código de 6 dígitos a <span className="font-medium text-foreground">{email}</span>. Vence en 10 minutos.</p>
      </div>
      {devNotice && (
        <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
          Modo desarrollo: no hay servidor de correo configurado. El código {devNotice === "console" ? "se imprimió en la consola del servidor" : "se guardó en la carpeta MAIL_OUTBOX_DIR"}.
        </p>
      )}
      <form
        noValidate
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit(code);
        }}
      >
        <FormRow label="Código de verificación" htmlFor="code" error={error ?? undefined}>
          <Input
            id="code"
            value={code}
            onChange={(e) => {
              const v = e.target.value.replace(/\D/g, "").slice(0, 6);
              setCode(v);
              if (v.length === 6) submit(v);
            }}
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            placeholder="000000"
            aria-invalid={!!error}
            className="h-12 text-center text-2xl tracking-[0.5em] tabular"
          />
        </FormRow>
        <Button type="submit" size="lg" disabled={pending || code.length !== 6}>
          {pending && <Loader2 className="animate-spin" />} Activar cuenta
        </Button>
      </form>
      {wantsEmailSync && <p className="text-xs text-muted-foreground">Después de activar tu cuenta te pediremos autorizar la lectura de las notificaciones de tu banco.</p>}
      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          disabled={cooldown > 0 || resending}
          onClick={() =>
            startResend(async () => {
              const r = await resendVerificationAction();
              if (r.ok) {
                toast.success(r.message);
                setCooldown(r.data.cooldownSeconds);
                setCode("");
                setError(null);
              } else toast.error(r.error);
            })
          }
          className="font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
        >
          {cooldown > 0 ? `Reenviar código en ${cooldown} s` : "Reenviar código"}
        </button>
        <button type="button" onClick={() => void logoutAction()} className="text-muted-foreground hover:text-foreground">
          Usar otra cuenta
        </button>
      </div>
    </div>
  );
}
