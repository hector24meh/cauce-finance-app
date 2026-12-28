import { z } from "zod";
import { cuid, hexColor, isoDate, moneyString, optionalCuid, optionalText } from "@/schemas/common";

export const GOAL_KINDS = ["HOME_DOWN_PAYMENT", "CAR", "EMERGENCY_FUND", "TRAVEL", "INVESTMENT", "RETIREMENT", "OTHER"] as const;

export const goalSchema = z
  .object({
    name: z.string().trim().min(2, "Nombre muy corto").max(80),
    kind: z.enum(GOAL_KINDS),
    targetAmount: moneyString(),
    startDate: isoDate,
    targetDate: isoDate,
    priority: z.enum(["HIGH", "MEDIUM", "LOW"]),
    monthlyContribution: moneyString({ allowZero: true }),
    accountId: optionalCuid,
    color: hexColor,
    status: z.enum(["ACTIVE", "ACHIEVED", "PAUSED"]).default("ACTIVE"),
  })
  .refine((v) => v.targetDate > v.startDate, { path: ["targetDate"], message: "Debe ser posterior a la fecha de inicio" });

export type GoalInput = z.infer<typeof goalSchema>;

export const contributionSchema = z
  .object({
    goalId: cuid,
    date: isoDate,
    amount: moneyString(),
    /** transfer: mueve dinero desde una cuenta; manual: sólo asigna (o retira) sin mover dinero. */
    mode: z.enum(["transfer", "manual"]),
    direction: z.enum(["deposit", "withdrawal"]).default("deposit"),
    fromAccountId: optionalCuid,
    notes: optionalText(500),
  })
  .refine((v) => v.mode === "manual" || !!v.fromAccountId, { path: ["fromAccountId"], message: "Selecciona la cuenta de origen" })
  .refine((v) => v.mode === "manual" || v.direction === "deposit", { path: ["direction"], message: "Los retiros se registran como ajuste manual" });

export type ContributionInput = z.infer<typeof contributionSchema>;
