import { z } from "zod";
import { cuid, isoDate, moneyString, optionalCuid } from "@/schemas/common";
import { PAYMENT_METHODS } from "@/schemas/transaction";

export const RECURRING_TYPES = ["INCOME", "EXPENSE", "TRANSFER", "CARD_PAYMENT"] as const;
export const INCOME_KINDS = ["SALARY", "BONUS", "COMMISSION", "OTHER"] as const;
export const FREQUENCIES = ["WEEKLY", "BIWEEKLY", "SEMIMONTHLY", "MONTHLY", "BIMONTHLY", "QUARTERLY", "ANNUAL"] as const;

export const recurringSchema = z
  .object({
    description: z.string().trim().min(2).max(200),
    amount: moneyString(),
    type: z.enum(RECURRING_TYPES),
    categoryId: optionalCuid,
    subcategoryId: optionalCuid,
    accountId: cuid,
    destinationAccountId: optionalCuid,
    paymentMethod: z.enum(PAYMENT_METHODS).default("OTHER"),
    frequency: z.enum(FREQUENCIES),
    startDate: isoDate,
    endDate: isoDate.optional().nullable().or(z.literal("").transform(() => null)),
    autoCreate: z.boolean().default(true),
    isActive: z.boolean().default(true),
    notes: z.string().trim().max(500).optional().nullable().transform((v) => v || null),
    /** Null = preferencia general de avisos; 0 = sin recordatorio. */
    reminderDaysBefore: z.coerce.number().int().min(0).max(30).optional().nullable(),
    isVariable: z.boolean().default(false),
    incomeKind: z.enum(INCOME_KINDS).optional().nullable(),
    /** Quincenal: dos días distintos del 1 al 31 (31 = último día). Mensual o mayor: un día fijo del mes. */
    monthDays: z.array(z.coerce.number().int().min(1).max(31)).max(2).default([]),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { path: ["endDate"], message: "Debe ser posterior al inicio" })
  // Los días que no aplican a la frecuencia elegida se descartan al guardar (ver recurring-service).
  .refine((v) => v.frequency !== "SEMIMONTHLY" || v.monthDays.length === 0 || (v.monthDays.length === 2 && v.monthDays[0] !== v.monthDays[1]), {
    path: ["monthDays"],
    message: "Elige dos días distintos",
  });


export type RecurringInput = z.infer<typeof recurringSchema>;
type OptionalKeys = "notes" | "reminderDaysBefore" | "isVariable" | "incomeKind" | "monthDays";
/** Para los servicios: los campos nuevos son opcionales (seed, pruebas, otros módulos). */
export type RecurringData = Omit<RecurringInput, OptionalKeys> & Partial<Pick<RecurringInput, OptionalKeys>>;
