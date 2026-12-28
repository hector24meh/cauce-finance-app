import { z } from "zod";
import { hexColor } from "@/schemas/common";

export const categorySchema = z.object({
  name: z.string().trim().min(2, "Nombre muy corto").max(60),
  kind: z.enum(["INCOME", "EXPENSE"]),
  color: hexColor,
  icon: z.string().trim().max(40).default("circle"),
  isEssential: z.boolean().default(false),
  subcategories: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
});

export type CategoryInput = z.infer<typeof categorySchema>;
export type CategoryFormValues = z.input<typeof categorySchema>;
