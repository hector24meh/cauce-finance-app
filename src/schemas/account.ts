import { z } from "zod";
import { hexColor, isoDate, moneyString, optionalText, percentString } from "@/schemas/common";

export const ACCOUNT_TYPES = ["CHECKING", "CASH", "SAVINGS", "INVESTMENT", "CREDIT_CARD", "DIGITAL"] as const;

export const creditCardFields = z.object({
  creditLimit: moneyString(),
  statementDay: z.coerce.number().int().min(1, "Día 1–31").max(31, "Día 1–31"),
  paymentDueDays: z.coerce.number().int().min(1).max(60),
  annualInterestRate: percentString,
  lastFour: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((v) => (v ? v : null))
    .pipe(z.string().regex(/^\d{4}$/, "Sólo los últimos 4 dígitos").nullable()),
});

export const accountSchema = z
  .object({
    name: z.string().trim().min(2, "Nombre muy corto").max(80),
    institution: optionalText(80),
    type: z.enum(ACCOUNT_TYPES),
    /** Para tarjetas: saldo ADEUDADO (positivo). El servicio lo registra como pasivo. */
    initialBalance: moneyString({ allowNegative: true, allowZero: true }),
    openedOn: isoDate,
    color: hexColor,
    /** Últimos 4 dígitos de la tarjeta de débito (asocia notificaciones por correo). */
    debitLastFour: z
      .string()
      .trim()
      .optional()
      .nullable()
      .transform((v) => (v ? v : null))
      .pipe(z.string().regex(/^\d{4}$/, "Sólo los últimos 4 dígitos").nullable()),
    creditCard: creditCardFields.optional().nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.type === "CREDIT_CARD" && !v.creditCard) {
      ctx.addIssue({ code: "custom", path: ["creditCard"], message: "Completa los datos de la tarjeta" });
    }
  });

export type AccountInput = z.infer<typeof accountSchema>;
export type AccountFormValues = z.input<typeof accountSchema>;
