"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTransition } from "react";
import { type DefaultValues, type FieldValues, type Path, type Resolver, useForm } from "react-hook-form";
import { toast } from "sonner";
import type { z } from "zod";
import type { ActionResult } from "@/types/action";

interface Options<TValues extends FieldValues, TData> {
  schema: z.ZodType<TValues>;
  defaultValues: DefaultValues<TValues>;
  action: (values: TValues) => Promise<ActionResult<TData> | void>;
  onSuccess?: (data: TData, message?: string) => void;
  successMessage?: string;
  /** No mostrar toast al tener éxito (cuando la UI ya muestra el resultado). */
  silentSuccess?: boolean;
}

/**
 * Une react-hook-form (validación inmediata en cliente) con una Server Action
 * (validación autoritativa en servidor). Los errores por campo del servidor se
 * reflejan en el formulario; los generales se muestran como toast.
 */
export function useActionForm<TValues extends FieldValues, TData = undefined>({
  schema,
  defaultValues,
  action,
  onSuccess,
  successMessage,
  silentSuccess = false,
}: Options<TValues, TData>) {
  const [isPending, startTransition] = useTransition();
  const form = useForm<TValues, unknown, TValues>({
    // zodResolver infiere entrada/salida por separado; aquí ambos coinciden con TValues.
    resolver: zodResolver(schema as never) as unknown as Resolver<TValues, unknown, TValues>,
    defaultValues,
    mode: "onTouched",
  });

  const submit = form.handleSubmit((values) => {
    startTransition(async () => {
      const result = await action(values);
      if (!result) return; // la acción redirigió
      if (result.ok) {
        const message = result.message ?? successMessage;
        if (message && !silentSuccess) toast.success(message);
        onSuccess?.(result.data, result.message);
        return;
      }
      if (result.fieldErrors) {
        for (const [field, messages] of Object.entries(result.fieldErrors)) {
          if (field !== "_") form.setError(field as Path<TValues>, { type: "server", message: messages[0] });
        }
      }
      toast.error(result.error);
    });
  });

  return { form, submit, isPending, errors: form.formState.errors };
}
