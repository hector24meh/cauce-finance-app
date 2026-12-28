import { z } from "zod";
import { TRANSACTION_TYPES } from "@/lib/finance/ledger";
import { cuid, isoDate, moneyString, optionalCuid, optionalText } from "@/schemas/common";

export const PAYMENT_METHODS = ["CASH", "DEBIT_CARD", "CREDIT_CARD", "TRANSFER", "DIRECT_DEBIT", "CHECK", "OTHER"] as const;
export const TRANSACTION_STATUSES = ["PENDING", "CLEARED", "VOID"] as const;
/** Tipos capturables desde el formulario general (el abono a deuda se registra en Deudas). */
export const FORM_TRANSACTION_TYPES = TRANSACTION_TYPES.filter((t) => t !== "DEBT_PAYMENT");

export const transactionSchema = z
  .object({
    date: isoDate,
    description: z.string().trim().min(2, "Describe el movimiento").max(200),
    amount: moneyString({ allowNegative: true }),
    type: z.enum(TRANSACTION_TYPES),
    status: z.enum(TRANSACTION_STATUSES).default("CLEARED"),
    accountId: cuid,
    destinationAccountId: optionalCuid,
    categoryId: optionalCuid,
    subcategoryId: optionalCuid,
    paymentMethod: z.enum(PAYMENT_METHODS).default("OTHER"),
    notes: optionalText(1000),
    isExtraordinary: z.boolean().default(false),
    goalId: optionalCuid,
    /** Compra a meses sin intereses (sólo egresos con tarjeta de crédito). */
    installmentMonths: z.coerce.number().int().min(0).max(48).optional().nullable(),
    /** Confirmación explícita para guardar aunque parezca duplicado. */
    force: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.type !== "ADJUSTMENT" && v.amount.startsWith("-")) {
      ctx.addIssue({ code: "custom", path: ["amount"], message: "El monto debe ser positivo (sólo los ajustes llevan signo)" });
    }
    if (v.installmentMonths && v.installmentMonths === 1) {
      ctx.addIssue({ code: "custom", path: ["installmentMonths"], message: "Mínimo 2 meses" });
    }
  });

export type TransactionInput = z.infer<typeof transactionSchema>;
export type TransactionFormValues = z.input<typeof transactionSchema>;

export const SORT_FIELDS = ["date", "amount", "description", "createdAt"] as const;

export const transactionQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  type: z.enum(TRANSACTION_TYPES).optional(),
  status: z.enum(TRANSACTION_STATUSES).optional(),
  accountId: z.string().cuid().optional(),
  categoryId: z.string().cuid().optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  min: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  max: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
  sort: z.enum(SORT_FIELDS).default("date"),
  dir: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().refine((n) => [25, 50, 100].includes(n)).default(25),
});

export type TransactionQuery = z.infer<typeof transactionQuerySchema>;

export const bulkActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("delete"), ids: z.array(cuid).min(1).max(500) }),
  z.object({ action: z.literal("status"), ids: z.array(cuid).min(1).max(500), status: z.enum(TRANSACTION_STATUSES) }),
  z.object({ action: z.literal("categorize"), ids: z.array(cuid).min(1).max(500), categoryId: cuid }),
]);
