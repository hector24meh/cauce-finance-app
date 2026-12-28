import { z } from "zod";
import { isValidISODate } from "@/lib/dates";

/** Monto decimal como string (máx. 12 enteros, 2 decimales). Nunca number. */
export const moneyString = (opts: { allowNegative?: boolean; allowZero?: boolean } = {}) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(/[,\s$]/g, ""))
    .pipe(
      z
        .string()
        .regex(opts.allowNegative ? /^-?\d{1,12}(\.\d{1,2})?$/ : /^\d{1,12}(\.\d{1,2})?$/, "Monto no válido (máx. 2 decimales)")
        .refine((v) => opts.allowZero || Number(v) !== 0, "El monto no puede ser cero"),
    );

export const isoDate = z.string().refine(isValidISODate, "Fecha no válida");
export const cuid = z.string().cuid("Identificador no válido");
export const optionalCuid = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? v : null))
  .pipe(z.string().cuid().nullable());
export const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color no válido");
export const percentString = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,4})?$/, "Porcentaje no válido")
  .refine((v) => Number(v) <= 300, "Máximo 300 %");
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
