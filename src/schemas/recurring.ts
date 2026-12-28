import { z } from "zod";
import { cuid, isoDate, moneyString, optionalCuid } from "@/schemas/common";
import { PAYMENT_METHODS } from "@/schemas/transaction";

export const RECURRING_TYPES = ["INCOME", "EXPENSE", "TRANSFER", "CARD_PAYMENT"] as const;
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
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { path: ["endDate"], message: "Debe ser posterior al inicio" });

export type RecurringInput = z.infer<typeof recurringSchema>;
