"use client";

import Link from "next/link";
import { useState } from "react";
import { Controller } from "react-hook-form";
import { Loader2, Mail } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormRow } from "@/components/shared/form-row";
import { useActionForm } from "@/hooks/use-action-form";
import { forgotPasswordAction, loginAction, registerAction, resetPasswordAction } from "@/features/auth/actions";
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "@/schemas/auth";

function Submit({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" size="lg" className="mt-2 w-full" disabled={pending}>
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </Button>
  );
}

function Header({ title, subtitle }: { title: string; subtitle: React.ReactNode }) {
  return (
    <div className="mb-7 space-y-1.5">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-sm text-muted-foreground">{subtitle}</p>
    </div>
  );
}

export function LoginForm({ next, notice }: { next?: string; notice?: string }) {
  const { form, submit, isPending, errors } = useActionForm({
    schema: loginSchema,
    defaultValues: { email: "", password: "" },
    action: (values) => loginAction(values, next),
  });
  return (
    <>
      <Header
        title="Inicia sesión"
        subtitle={
          <>
            ¿No tienes cuenta?{" "}
            <Link href="/register" className="font-medium text-foreground underline-offset-4 hover:underline">
              Crea una
            </Link>
          </>
        }
      />
      {notice && <p className="mb-5 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm">{notice}</p>}
      <form onSubmit={submit} noValidate className="grid gap-4">
        <FormRow label="Correo" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />
        </FormRow>
        <FormRow label="Contraseña" htmlFor="password" error={errors.password?.message}>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={!!errors.password}
            {...form.register("password")}
          />
        </FormRow>
        <div className="-mt-1 text-right">
          <Link href="/forgot-password" className="text-xs text-muted-foreground hover:text-foreground">
            ¿Olvidaste tu contraseña?
          </Link>
        </div>
        <Submit pending={isPending}>Entrar</Submit>
      </form>
    </>
  );
}

export function RegisterForm() {
  const { form, submit, isPending, errors } = useActionForm({
    schema: registerSchema,
    defaultValues: { name: "", email: "", password: "", confirmPassword: "", wantsEmailSync: false },
    action: registerAction,
  });
  return (
    <>
      <Header
        title="Crea tu cuenta"
        subtitle={
          <>
            ¿Ya tienes cuenta?{" "}
            <Link href="/login" className="font-medium text-foreground underline-offset-4 hover:underline">
              Inicia sesión
            </Link>
          </>
        }
      />
      <form onSubmit={submit} noValidate className="grid gap-4">
        <FormRow label="Nombre" htmlFor="name" error={errors.name?.message}>
          <Input id="name" autoComplete="name" aria-invalid={!!errors.name} {...form.register("name")} />
        </FormRow>
        <FormRow label="Correo" htmlFor="email" error={errors.email?.message}>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />
        </FormRow>
        <FormRow label="Contraseña" htmlFor="password" error={errors.password?.message} hint="Mínimo 10 caracteres, con letras y números.">
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
        </FormRow>
        <FormRow label="Confirmar contraseña" htmlFor="confirmPassword" error={errors.confirmPassword?.message}>
          <Input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!errors.confirmPassword}
            {...form.register("confirmPassword")}
          />
        </FormRow>
        <label className="flex items-start gap-3 rounded-md border bg-subtle p-3 text-sm">
          <Controller
            control={form.control}
            name="wantsEmailSync"
            render={({ field }) => <Checkbox checked={field.value} onCheckedChange={(c) => field.onChange(c === true)} className="mt-0.5" aria-describedby="sync-help" />}
          />
          <span>
            <span className="flex items-center gap-1.5 font-medium"><Mail className="size-3.5" aria-hidden /> Detectar mis compras desde mi correo</span>
            <span id="sync-help" className="mt-0.5 block text-xs text-muted-foreground">
              Leeremos sólo las notificaciones de tu banco (compras, cargos y depósitos) para proponerte movimientos. Acceso de sólo lectura; puedes desconectarlo cuando quieras.
            </span>
          </span>
        </label>
        <Submit pending={isPending}>Crear cuenta</Submit>
      </form>
    </>
  );
}

export function ForgotPasswordForm() {
  const [sent, setSent] = useState<string | null>(null);
  const { form, submit, isPending, errors } = useActionForm({
    schema: forgotPasswordSchema,
    defaultValues: { email: "" },
    action: forgotPasswordAction,
    silentSuccess: true,
    onSuccess: (_d, message) => setSent(message ?? "Revisa tu correo."),
  });
  return (
    <>
      <Header title="Recupera tu contraseña" subtitle="Te enviaremos un enlace válido por 30 minutos." />
      {sent ? (
        <div className="space-y-5">
          <p className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2.5 text-sm">{sent}</p>
          <Button asChild variant="outline" className="w-full">
            <Link href="/login">Volver a iniciar sesión</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="grid gap-4">
          <FormRow label="Correo" htmlFor="email" error={errors.email?.message}>
            <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />
          </FormRow>
          <Submit pending={isPending}>Enviar enlace</Submit>
          <Link href="/login" className="text-center text-sm text-muted-foreground hover:text-foreground">
            Volver
          </Link>
        </form>
      )}
    </>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  const { form, submit, isPending, errors } = useActionForm({
    schema: resetPasswordSchema,
    defaultValues: { token, password: "", confirmPassword: "" },
    action: resetPasswordAction,
  });
  return (
    <>
      <Header title="Nueva contraseña" subtitle="Al cambiarla se cerrarán todas tus sesiones abiertas." />
      <form onSubmit={submit} noValidate className="grid gap-4">
        <input type="hidden" {...form.register("token")} />
        <FormRow label="Contraseña" htmlFor="password" error={errors.password?.message ?? errors.token?.message} hint="Mínimo 10 caracteres, con letras y números.">
          <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
        </FormRow>
        <FormRow label="Confirmar contraseña" htmlFor="confirmPassword" error={errors.confirmPassword?.message}>
          <Input id="confirmPassword" type="password" autoComplete="new-password" {...form.register("confirmPassword")} />
        </FormRow>
        <Submit pending={isPending}>Guardar contraseña</Submit>
      </form>
    </>
  );
}
