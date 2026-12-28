import { z } from "zod";
import { cuid, moneyString, optionalText } from "@/schemas/common";

export const budgetSchema = z
  .object({
    name: z.string().trim().min(2, "Nombre muy corto").max(80),
    period: z.enum(["MONTHLY", "ANNUAL"]),
    year: z.coerce.number().int().min(2000).max(2100),
    month: z.coerce.number().int().min(0).max(12),
    totalLimit: optionalText(20).pipe(z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, "Monto no válido").nullable()),
    alertThreshold: z.coerce.number().int().min(1, "1–100").max(100, "1–100"),
    items: z.array(z.object({ categoryId: cuid, limit: moneyString() })).max(60),
  })
  .superRefine((v, ctx) => {
    if (v.period === "MONTHLY" && v.month < 1) ctx.addIssue({ code: "custom", path: ["month"], message: "Selecciona el mes" });
    const ids = v.items.map((i) => i.categoryId);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", path: ["items"], message: "Hay categorías repetidas" });
    if (v.items.length === 0 && !v.totalLimit) ctx.addIssue({ code: "custom", path: ["items"], message: "Define un límite general o al menos una categoría" });
  })
  .transform((v) => ({ ...v, month: v.period === "ANNUAL" ? 0 : v.month }));

export type BudgetInput = z.infer<typeof budgetSchema>;
export type BudgetFormValues = z.input<typeof budgetSchema>;
