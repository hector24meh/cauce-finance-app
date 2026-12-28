"use client";

import { Controller } from "react-hook-form";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormRow } from "@/components/shared/form-row";
import { SelectField } from "@/components/shared/select-field";
import { TIMEZONES } from "@/config/app";
import { changePasswordAction } from "@/features/auth/actions";
import { updateProfileAction } from "@/features/settings/actions";
import { useActionForm } from "@/hooks/use-action-form";
import { changePasswordSchema } from "@/schemas/auth";
import { profileSchema } from "@/schemas/settings";

export function ProfileForm({ name, email, timezone }: { name: string; email: string; timezone: string }) {
  const { form, submit, isPending, errors } = useActionForm({ schema: profileSchema, defaultValues: { name, timezone }, action: updateProfileAction });
  return (
    <form onSubmit={submit} noValidate className="grid max-w-md gap-4">
      <FormRow label="Correo" htmlFor="p-email" hint="El correo identifica tu cuenta y no puede cambiarse aquí.">
        <Input id="p-email" value={email} disabled readOnly />
      </FormRow>
      <FormRow label="Nombre" htmlFor="p-name" error={errors.name?.message}>
        <Input id="p-name" {...form.register("name")} />
      </FormRow>
      <FormRow label="Zona horaria" htmlFor="p-tz" error={errors.timezone?.message} hint="Define qué día es 'hoy' y los cortes de mes.">
        <Controller control={form.control} name="timezone" render={({ field }) => (
          <SelectField id="p-tz" value={field.value} onChange={(v) => field.onChange(v)} options={[...new Set([timezone, ...TIMEZONES])].map((t) => ({ value: t, label: t.replace("America/", "").replace("_", " ") }))} />
        )} />
      </FormRow>
      <FormRow label="Moneda" htmlFor="p-cur" hint="Cauce opera en pesos mexicanos.">
        <Input id="p-cur" value="MXN — Peso mexicano" disabled readOnly />
      </FormRow>
      <div><Button type="submit" disabled={isPending}>{isPending && <Loader2 className="animate-spin" />} Guardar perfil</Button></div>
    </form>
  );
}

export function PasswordForm() {
  const { form, submit, isPending, errors } = useActionForm({
    schema: changePasswordSchema,
    defaultValues: { currentPassword: "", password: "", confirmPassword: "" },
    action: changePasswordAction,
    onSuccess: () => form.reset(),
  });
  return (
    <form onSubmit={submit} noValidate className="grid max-w-md gap-4">
      <FormRow label="Contraseña actual" htmlFor="pw-cur" error={errors.currentPassword?.message}>
        <Input id="pw-cur" type="password" autoComplete="current-password" {...form.register("currentPassword")} />
      </FormRow>
      <FormRow label="Nueva contraseña" htmlFor="pw-new" error={errors.password?.message} hint="Mínimo 10 caracteres, con letras y números.">
        <Input id="pw-new" type="password" autoComplete="new-password" {...form.register("password")} />
      </FormRow>
      <FormRow label="Confirmar nueva contraseña" htmlFor="pw-conf" error={errors.confirmPassword?.message}>
        <Input id="pw-conf" type="password" autoComplete="new-password" {...form.register("confirmPassword")} />
      </FormRow>
      <div><Button type="submit" variant="outline" disabled={isPending}>{isPending && <Loader2 className="animate-spin" />} Cambiar contraseña</Button></div>
    </form>
  );
}
