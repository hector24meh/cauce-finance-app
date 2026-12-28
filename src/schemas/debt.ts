import Decimal from "decimal.js";
import { z } from "zod";
import { cuid, isoDate, moneyString, optionalCuid, optionalText, percentString } from "@/schemas/common";

export const DEBT_KINDS = ["AUTO", "PERSONAL", "MORTGAGE", "BANK_LOAN", "PERSONAL_DEBT", "FINANCING"] as const;

export const debtSchema = z
  .object({
    name: z.string().trim().min(2, "Nombre muy corto").max(80),
    kind: z.enum(DEBT_KINDS),
    lender: optionalText(80),
    originalAmount: moneyString(),
    annualInterestRate: percentString,
    termPeriods: z.coerce.number().int().min(1, "Mínimo 1").max(600, "Máximo 600"),
    frequency: z.enum(["WEEKLY", "BIWEEKLY", "MONTHLY"]),
    startDate: isoDate,
    firstPaymentDate: isoDate,
    /** Vacío = se calcula con amortización francesa. */
    paymentAmount: optionalText(20).pipe(z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, "Monto no válido").nullable()),
    paymentAccountId: optionalCuid,
    notes: optionalText(1000),
  })
  .refine((v) => v.firstPaymentDate >= v.startDate, { path: ["firstPaymentDate"], message: "Debe ser igual o posterior al inicio" });

export type DebtInput = z.infer<typeof debtSchema>;

const optionalMoney = optionalText(20).pipe(z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, "Monto no válido").nullable());

export const debtPaymentSchema = z
  .object({
    debtId: cuid,
    date: isoDate,
    amount: moneyString(),
    fromAccountId: cuid,
    isExtra: z.boolean().default(false),
    /** Desglose manual (por ejemplo, el que indica el estado de cuenta del banco). */
    principal: optionalMoney,
    interest: optionalMoney,
    notes: optionalText(500),
  })
  .superRefine((v, ctx) => {
    const manual = v.principal !== null || v.interest !== null;
    if (manual && (v.principal === null || v.interest === null)) {
      ctx.addIssue({ code: "custom", path: ["principal"], message: "Indica capital e interés, o deja ambos vacíos" });
    }
    if (v.principal !== null && v.interest !== null) {
      if (!new Decimal(v.principal).plus(v.interest).equals(new Decimal(v.amount))) {
        ctx.addIssue({ code: "custom", path: ["amount"], message: "Capital + interés debe igualar el monto" });
      }
    }
  });

export type DebtPaymentInput = z.infer<typeof debtPaymentSchema>;
